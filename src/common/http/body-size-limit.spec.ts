import { NestExpressApplication } from '@nestjs/platform-express';

import { configureBodySizeLimit } from './body-size-limit';

type Middleware = (
  req: { headers: Record<string, string | undefined> },
  res: { status: jest.Mock; json: jest.Mock },
  next: jest.Mock,
) => unknown;

/**
 * Pins the public contract of `configureBodySizeLimit`: its signature
 * (`app: NestExpressApplication, limitBytes: number = 1024 * 1024` returning
 * `void`) and the guard it installs for oversized payloads.
 */
describe('configureBodySizeLimit', () => {
  const createApp = () => {
    const use = jest.fn();
    const app = { use } as unknown as NestExpressApplication;
    return { app, use };
  };

  const createRes = () => {
    const res = { status: jest.fn(), json: jest.fn() };
    res.status.mockReturnValue(res);
    return res;
  };

  it('accepts (app, limitBytes) and returns void', () => {
    const { app } = createApp();

    const result: void = configureBodySizeLimit(app, 2048);

    expect(result).toBeUndefined();
  });

  it('defaults limitBytes to 1MB (1024 * 1024)', () => {
    const { app, use } = createApp();

    configureBodySizeLimit(app);

    expect(use).toHaveBeenCalledTimes(1);
    const middleware = use.mock.calls[0][0] as Middleware;

    // Exactly 1MB is allowed through.
    const allowedRes = createRes();
    const allowedNext = jest.fn();
    middleware(
      { headers: { 'content-length': String(1024 * 1024) } },
      allowedRes,
      allowedNext,
    );
    expect(allowedNext).toHaveBeenCalledTimes(1);
    expect(allowedRes.status).not.toHaveBeenCalled();

    // One byte over 1MB is rejected with 413.
    const rejectedRes = createRes();
    const rejectedNext = jest.fn();
    middleware(
      { headers: { 'content-length': String(1024 * 1024 + 1) } },
      rejectedRes,
      rejectedNext,
    );
    expect(rejectedNext).not.toHaveBeenCalled();
    expect(rejectedRes.status).toHaveBeenCalledWith(413);
  });

  it('rejects payloads above the supplied limitBytes with a 413 envelope', () => {
    const { app, use } = createApp();

    configureBodySizeLimit(app, 100);
    const middleware = use.mock.calls[0][0] as Middleware;

    const res = createRes();
    const next = jest.fn();
    middleware(
      { headers: { 'content-length': '101', 'x-request-id': 'req-1' } },
      res,
      next,
    );

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(413);
    expect(res.json).toHaveBeenCalledWith({
      statusCode: 413,
      error: 'Payload Too Large',
      message: 'Request body exceeds maximum size of 100 bytes',
      errorCode: 'PAYLOAD_TOO_LARGE',
      requestId: 'req-1',
    });
  });

  it('falls back to an unknown requestId when the header is absent', () => {
    const { app, use } = createApp();

    configureBodySizeLimit(app, 10);
    const middleware = use.mock.calls[0][0] as Middleware;

    const res = createRes();
    middleware({ headers: { 'content-length': '11' } }, res, jest.fn());

    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: 'unknown' }),
    );
  });

  it('passes through requests with no content-length header', () => {
    const { app, use } = createApp();

    configureBodySizeLimit(app, 10);
    const middleware = use.mock.calls[0][0] as Middleware;

    const res = createRes();
    const next = jest.fn();
    middleware({ headers: {} }, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(res.status).not.toHaveBeenCalled();
  });
});
