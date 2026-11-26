import { defineHandler } from "nitro/h3";
export default defineHandler(() =>
  Response.json({ status: "ok", service: "commerce" }),
);
