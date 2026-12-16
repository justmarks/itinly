import type { Request, Response, NextFunction } from "express";
import {
  requireAuth,
  configureAuth,
  _resetAuthForTests,
} from "../../src/middleware/auth";

function makeReq(headers: Record<string, string> = {}): Request {
  return { headers } as unknown as Request;
}

function makeRes() {
  const res = {
    status: jest.fn(),
    json: jest.fn(),
  };
  res.status.mockReturnValue(res);
  res.json.mockReturnValue(res);
  return res as unknown as Response;
}

// A minimal JWT-shaped token. Doesn't need to be cryptographically
// valid — the mock validator decides accept/reject.
const jwtShaped =
  "eyJhbGciOiJFUzI1NiJ9.eyJzdWIiOiJ4In0.signature-here-as-base64url";

describe("requireAuth middleware (Supabase-only)", () => {
  let next: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    next = jest.fn();
    _resetAuthForTests();
  });

  afterAll(() => {
    _resetAuthForTests();
  });

  it("rejects request with no Authorization header", async () => {
    configureAuth({ supabaseValidator: jest.fn() });
    const res = makeRes();
    await requireAuth(makeReq(), res, next as unknown as NextFunction);
    expect((res.status as jest.Mock).mock.calls[0][0]).toBe(401);
    expect(next).not.toHaveBeenCalled();
  });

  it("rejects Authorization header that is not Bearer scheme", async () => {
    configureAuth({ supabaseValidator: jest.fn() });
    const res = makeRes();
    await requireAuth(
      makeReq({ authorization: "Basic dXNlcjpwYXNz" }),
      res,
      next as unknown as NextFunction,
    );
    expect((res.status as jest.Mock).mock.calls[0][0]).toBe(401);
    expect(next).not.toHaveBeenCalled();
  });

  it("validates via Supabase and attaches user info", async () => {
    const validator = jest.fn().mockResolvedValue({
      sub: "supabase-uuid-1",
      email: "alice@example.com",
      provider: "google",
    });
    configureAuth({ supabaseValidator: validator });

    const req = makeReq({ authorization: `Bearer ${jwtShaped}` });
    const res = makeRes();
    await requireAuth(req, res, next as unknown as NextFunction);

    expect(validator).toHaveBeenCalledWith(jwtShaped);
    expect(req.userId).toBe("supabase-uuid-1");
    expect(req.userEmail).toBe("alice@example.com");
    expect(req.authSource).toBe("supabase");
    // Provider tokens come from `connections`, never the request.
    expect(req.accessToken).toBeUndefined();
    expect(next).toHaveBeenCalled();
  });

  it("rejects legacy Google access tokens without calling the validator", async () => {
    const validator = jest.fn();
    configureAuth({ supabaseValidator: validator });

    const res = makeRes();
    await requireAuth(
      makeReq({ authorization: "Bearer ya29.legacy-google-token" }),
      res,
      next as unknown as NextFunction,
    );

    expect(validator).not.toHaveBeenCalled();
    expect((res.status as jest.Mock).mock.calls[0][0]).toBe(401);
    expect(next).not.toHaveBeenCalled();
  });

  it("returns 401 when the Supabase validator rejects", async () => {
    configureAuth({
      supabaseValidator: jest.fn().mockRejectedValue(new Error("expired")),
    });

    const res = makeRes();
    await requireAuth(
      makeReq({ authorization: `Bearer ${jwtShaped}` }),
      res,
      next as unknown as NextFunction,
    );

    expect((res.status as jest.Mock).mock.calls[0][0]).toBe(401);
    expect((res.json as jest.Mock).mock.calls[0][0]).toHaveProperty("error");
    expect(next).not.toHaveBeenCalled();
  });

  it("returns 401 when Supabase Auth isn't configured", async () => {
    const res = makeRes();
    await requireAuth(
      makeReq({ authorization: `Bearer ${jwtShaped}` }),
      res,
      next as unknown as NextFunction,
    );

    expect((res.status as jest.Mock).mock.calls[0][0]).toBe(401);
    expect(next).not.toHaveBeenCalled();
  });
});
