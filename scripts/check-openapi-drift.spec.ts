import * as fs from 'fs';
import * as path from 'path';

jest.mock('fs');

describe('check-openapi-drift', () => {
  const committedSpecPath = path.resolve(
    __dirname,
    '..',
    'openapi',
    'openapi.json',
  );

  let exitSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;
  let logSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();

    exitSpy = jest.spyOn(process, 'exit').mockImplementation(((
      code?: number,
    ) => {
      throw new Error(`process.exit(${code})`);
    }) as never);
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    logSpy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    exitSpy.mockRestore();
    errorSpy.mockRestore();
    logSpy.mockRestore();
  });

  it('pins the checkDrift signature', () => {
    const { checkDrift } = require('./check-openapi-drift');
    const _checkDrift: () => Promise<void> = checkDrift;
    expect(typeof _checkDrift).toBe('function');
  });

  it('exits with 1 when the committed spec is missing', async () => {
    (fs.existsSync as jest.Mock).mockReturnValue(false);

    const { checkDrift } = require('./check-openapi-drift');

    await expect(checkDrift()).rejects.toThrow('process.exit(1)');

    expect(exitSpy).toHaveBeenCalledWith(1);
    expect(errorSpy).toHaveBeenCalled();
    const messages = errorSpy.mock.calls
      .map((args) => args.join(' '))
      .join('\n');
    expect(messages).toContain(committedSpecPath);
  });

  it('exits with 0 when there is no drift', async () => {
    const committedContent = JSON.stringify({ openapi: '3.0.0' }, null, 2);

    (fs.existsSync as jest.Mock).mockReturnValue(true);
    (fs.readFileSync as jest.Mock).mockReturnValue(committedContent);

    const createDocument = jest.fn().mockReturnValue({
      openapi: '3.0.0',
    });
    const create = jest.fn().mockResolvedValue({});

    jest.doMock('@nestjs/core', () => ({
      NestFactory: { create },
    }));
    jest.doMock('@nestjs/swagger', () => ({
      SwaggerModule: { createDocument },
      DocumentBuilder: jest.fn().mockImplementation(() => ({
        setTitle: jest.fn().mockReturnThis(),
        setDescription: jest.fn().mockReturnThis(),
        setVersion: jest.fn().mockReturnThis(),
        addBearerAuth: jest.fn().mockReturnThis(),
        build: jest.fn().mockReturnValue({}),
      })),
    }));

    const { checkDrift } = require('./check-openapi-drift');

    await expect(checkDrift()).rejects.toThrow('process.exit(0)');

    expect(exitSpy).toHaveBeenCalledWith(0);
    expect(create).toHaveBeenCalled();
    expect(createDocument).toHaveBeenCalled();
  });
});