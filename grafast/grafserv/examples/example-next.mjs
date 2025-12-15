import { grafserv } from "grafserv/next";

import preset from "./graphile.config.mjs";
import schema from "./schema.mjs";

// Create a Grafserv instance
const serv = grafserv({ schema, preset });

// Next App Router handlers
export const { GET, POST, OPTIONS } = serv.createHandler();

