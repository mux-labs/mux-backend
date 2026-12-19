import { NestExpressApplication } from '@nestjs/platform-express';
import { configureBodySizeLimit } from './body-size-limit';

interface MockRequest {
  headers: Record<string, string | undefined>;
}

interface MockResponse {
  status: jest.Mock;
  json: jest.Mock;
}

function createApp() {
  let middleware: (req: MockRequest, res: MockResponse, next: jest.Mock) => void;
  const app = {
    use: jest.fn((fn: typeof middleware) => {
      middleware = fn;
    }),
  } as unknown as NestExpressApplication;

  return {
    app,
    run: (req: MockRequest, res: MockResponse, next: jest.Mock) =>
      middleware(req, res, next),
  };
}

function createResponse(): MockResponse {
  const res: MockResponse = {
    status: jest.fn(),
    json: jest.fn(),
  };
  res.status.mockReturnValue(res);
  return res;
}

describe('configureBodySizeLimit', () => {
  it('rejects oversized payloads with a 413 error', () => {
    const { app, run } = createApp();
    configureBodySizeLimit(app, 100);

    const req: MockRequest = { headers: { 'content-length': '101' } };
    const res = createResponse();
    const next = jest.fn();

    run(req, res, next);

    expect(res.status).toHaveBeenCalledWith(413);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 413,
        error: 'Payload Too Large',
        errorCode: 'PAYLOAD_TOO_LARGE',
      }),
    );
    expect(next).not.toHaveBeenCalled();
  });

  it('allows payloads within the configured limit', () => {
    const { app, run } = createApp();
    configureBodySizeLimit(app, 100);

    const req: MockRequest = { headers: { 'content-length': '100' } };
    const res = createResponse();
    const next = jest.fn();

    run(req, res, next);

    expect(res.status).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalled();
  });

  it('defaults to a 1MB limit', () => {
    const { app, run } = createApp();
    configureBodySizeLimit(app);

    const req: MockRequest = {
      headers: { 'content-length': String(1024 * 1024 + 1) },
    };
    const res = createResponse();
    const next = jest.fn();

    run(req, res, next);

    expect(res.status).toHaveBeenCalledWith(413);
    expect(next).not.toHaveBeenCalled();
  });
});
