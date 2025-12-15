import {
  GrafservBase,
} from '../../core/base'
import { GrafservBody, GrafservConfig, RequestDigest } from '../../interfaces'
import { processHeaders } from '../../utils'

declare global {
  namespace Grafast {
    interface RequestContext {
      next: {
        req: Request
      }
    }
  }
}

// normalize for grafserv
function getDigest(req: Request): RequestDigest {
  // Convert Web API Headers to a plain object for Grafserv
  const headers: Record<string, string> = {}
  req.headers.forEach((value, key) => {
    headers[key] = value
  })

  const url = new URL(req.url)

  return {
    httpVersionMajor: 1, // Next.js abstracts this, safe to default
    httpVersionMinor: 0,
    isSecure: url.protocol === 'https:',
    method: req.method,
    path: url.pathname,
    headers: processHeaders(headers),
    getQueryParams() {
      const searchParams = url.searchParams

      const query: Record<string, string | string[]> = {}
      searchParams.forEach((value, key) => {
        if (Object.hasOwn(query, key)) {
          const current = query[key]
          if (Array.isArray(current)) {
            current.push(value)
          } else {
            query[key] = [current as string, value]
          }
        } else {
          query[key] = value
        }
      })

      return query
    },
    async getBody(): Promise<GrafservBody> {
      // App Router requests usually consume the body stream.
      // We return a promise that resolves to the parsed body.
      const contentType = req.headers.get('content-type')
      if (contentType && contentType.includes('application/json')) {
        try {
          const json = await req.json()

          return {
            type: 'json',
            json,
          }
        } catch {
          return {
            type: 'json',
            json: null,
          }
        }
      }

      const text = await req.text()

      return {
        type: 'text',
        text,
      }
    },
    requestContext: {
      next: {
        req,
      },
    },
  }
}

export class NextGrafserv extends GrafservBase {
  /**
   * Next.js App Router expects us to export GET/POST functions.
   */
  createHandlers() {
    const handle = async (req: Request) => {
      const digest = getDigest(req)

      const result = await this.processRequest(digest)

      if (result === null) {
        return new Response('Not Found', { status: 404 })
      }

      switch (result.type) {
        case 'error': {
          return new Response(result.error.message, {
            status: result.statusCode,
            headers: result.headers,
          })
        }
        case 'json': {
          const { statusCode: status, headers, json } = result

          return new Response(JSON.stringify(json), {
            headers,
            status,
          })
        }
        case 'buffer': {
          const { statusCode: status, headers, buffer } = result
          const stream = new ReadableStream({
            start(controller) {
              controller.enqueue(buffer)
              controller.close()
            },
          })

          return new Response(stream, {
            headers,
            status,
          })
        }
        case 'bufferStream': {
          const { statusCode: status, headers, bufferIterator } = result

          const stream = new ReadableStream({
            async pull(controller) {
              for await (const chunk of bufferIterator) {
                controller.enqueue(chunk)
              }
              controller.close()
            },
          })

          return new Response(stream, {
            headers,
            status,
          })
        }
        case 'noContent': {
          const { statusCode: status, headers } = result

          return new Response(null, {
            headers,
            status,
          })
        }
        default: {
          return new Response('Internal Server Error', { status: 500 })
        }
      }
    }

    return {
      GET: handle,
      POST: handle,
      OPTIONS: () =>
        Promise.resolve(
          new Response(null, {
            status: 204,
            headers: {
              Allow: 'GET, POST, OPTIONS',
              'Access-Control-Allow-Origin': '*',
              'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
              'Access-Control-Allow-Headers': 'Authorization, X-Requested-With, Content-Type, Accept',
            },
          })
        ),
    }
  }
}

export function grafserv(config: GrafservConfig) {
  return new NextGrafserv(config)
}
