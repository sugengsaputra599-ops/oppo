import { getStore } from "@netlify/blobs";
import { createHandler } from "./handler.mjs";

export const config = { path: "/api/*" };

export default async (req) =>
  createHandler({ store: getStore({ name: "oppo-kpi", consistency: "strong" }), env: process.env })(req);
