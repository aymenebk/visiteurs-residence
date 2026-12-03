import { randomUUID } from "node:crypto";

import type { FastifyInstance } from "fastify";

/** A minimal valid JPEG body (signature + padding). */
export const JPEG = (() => {
  const data = Buffer.alloc(2000, 0x22);
  data.set([0xff, 0xd8, 0xff, 0xe0], 0);
  return data;
})();

const nowIso = () => new Date().toISOString();

export function entryData(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    idempotencyKey: randomUUID(),
    capturedAt: nowIso(),
    capturedOffline: false,
    sentAt: nowIso(),
    plate: "1234567.123.16",
    plateNonStandardConfirmed: false,
    bloc: 5,
    apartment: 12,
    withoutPhoto: false,
    closePreviousOpenVisit: false,
    ...overrides,
  };
}

export function exitData(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    idempotencyKey: randomUUID(),
    capturedAt: nowIso(),
    capturedOffline: false,
    sentAt: nowIso(),
    plate: "1234567.123.16",
    plateNonStandardConfirmed: false,
    withoutPhoto: false,
    recordWithoutEntry: false,
    ...overrides,
  };
}

/** multipart/form-data body: a JSON `data` part and an optional JPEG `photo` part. */
export function multipart(data: unknown, photo?: Buffer): { body: Buffer; contentType: string } {
  const boundary = `----visits-test-${randomUUID()}`;
  const parts: Buffer[] = [];
  if (data !== undefined) {
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="data"\r\n` +
          `Content-Type: application/json\r\n\r\n${JSON.stringify(data)}\r\n`,
      ),
    );
  }
  if (photo) {
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="photo"; filename="plate.jpg"\r\n` +
          `Content-Type: image/jpeg\r\n\r\n`,
      ),
      photo,
      Buffer.from("\r\n"),
    );
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return { body: Buffer.concat(parts), contentType: `multipart/form-data; boundary=${boundary}` };
}

export function postItem(
  app: FastifyInstance,
  url: "/v1/visits/entries" | "/v1/visits/exits",
  token: string,
  data: unknown,
  photo?: Buffer,
) {
  const { body, contentType } = multipart(data, photo);
  return app.inject({
    method: "POST",
    url,
    headers: { authorization: `Bearer ${token}`, "content-type": contentType },
    payload: body,
  });
}

export const postEntry = (app: FastifyInstance, token: string, data: unknown, photo?: Buffer) =>
  postItem(app, "/v1/visits/entries", token, data, photo);

export const postExit = (app: FastifyInstance, token: string, data: unknown, photo?: Buffer) =>
  postItem(app, "/v1/visits/exits", token, data, photo);

export function postJson(app: FastifyInstance, url: string, token: string, payload: unknown) {
  return app.inject({
    method: "POST",
    url,
    headers: { authorization: `Bearer ${token}` },
    payload: payload as Record<string, unknown>,
  });
}
