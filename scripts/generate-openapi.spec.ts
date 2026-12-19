import { resolve } from 'path';
import { writeFileSync } from 'fs';
import { NestFactory } from '@nestjs/core';
import { SwaggerModule } from '@nestjs/swagger';
import type { OpenAPIObject } from '@nestjs/swagger';
import {
  parseArgs,
  applySecurityRequirements,
  main,
} from './generate-openapi';

jest.mock('@nestjs/core', () => ({
  NestFactory: { create: jest.fn() },
}));

jest.mock('@nestjs/swagger', () => ({
  SwaggerModule: { createDocument: jest.fn() },
  DocumentBuilder: jest.fn().mockImplementation(() => ({
    setTitle: jest.fn().mockReturnThis(),
    setDescription: jest.fn().mockReturnThis(),
    setVersion: jest.fn().mockReturnThis(),
    addBearerAuth: jest.fn().mockReturnThis(),
    build: jest.fn().mockReturnValue({}),
  })),
}));

jest.mock('fs', () => ({
  writeFileSync: jest.fn(),
}));

// Compile-time signature pins. Any change to these signatures fails type-checking.
const _parseArgs: (argv: string[]) => { format: 'json' | 'yaml'; out: string } =
  parseArgs;
const _applySecurityRequirements: (doc: OpenAPIObject) => OpenAPIObject =
  applySecurityRequirements;
const _main: () => Promise<void> = main;

describe('generate-openapi script', () => {
  let exitSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    exitSpy = jest.spyOn(process, 'exit').mockImplementation(((
      code?: number,
    ) => {
      throw new Error(`process.exit(${code})`);
    }) as never);
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    exitSpy.mockRestore();
    errorSpy.mockRestore();
  });

  describe('parseArgs', () => {
    it('has the expected call shape', () => {
      expect(typeof _parseArgs).toBe('function');
      expect(parseArgs.length).toBe(1);
    });

    it('returns json format and default out path for empty argv', () => {
      expect(parseArgs([])).toEqual({
        format: 'json',
        out: resolve(__dirname, '..', 'openapi.json'),
      });
    });

    it('parses --format yaml and produces a .yaml out path', () => {
      const result = parseArgs(['node', 'script', '--format', 'yaml']);
      expect(result.format).toBe('yaml');
      expect(result.out.endsWith('.yaml')).toBe(true);
    });

    it('exits with code 1 for an invalid --format value', () => {
      expect(() =>
        parseArgs(['node', 'script', '--format', 'xml']),
      ).toThrow('process.exit(1)');
      expect(exitSpy).toHaveBeenCalledWith(1);
      expect(errorSpy).toHaveBeenCalled();
    });
  });

  describe('applySecurityRequirements', () => {
    it('has the expected call shape', () => {
      expect(typeof _applySecurityRequirements).toBe('function');
      expect(applySecurityRequirements.length).toBe(1);
    });

    it('returns an empty doc unchanged', () => {
      const doc = { paths: {} } as unknown as OpenAPIObject;
      expect(applySecurityRequirements(doc)).toBe(doc);
    });

    it('applies ApiKeyAuth to non-public operations and [] to public ones', () => {
      const doc = {
        paths: {
          '/private': {
            get: { operationId: 'getPrivate' },
          },
          '/public': {
            get: { operationId: 'getPublic', security: [] },
          },
        },
      } as unknown as OpenAPIObject;

      const result = applySecurityRequirements(doc) as any;

      expect(result.paths['/private'].get.security).toEqual([
        { ApiKeyAuth: [] },
      ]);
      expect(result.paths['/public'].get.security).toEqual([]);
    });

    it('leaves an existing security override untouched', () => {
      const override = [{ OtherAuth: [] }];
      const doc = {
        paths: {
          '/custom': {
            get: { operationId: 'getCustom', security: override },
          },
        },
      } as unknown as OpenAPIObject;

      const result = applySecurityRequirements(doc) as any;

      expect(result.paths['/custom'].get.security).toEqual(override);
    });
  });

  describe('main', () => {
    const originalArgv = process.argv;

    beforeEach(() => {
      process.argv = ['node', 'script'];
      (NestFactory.create as jest.Mock).mockResolvedValue({
        close: jest.fn().mockResolvedValue(undefined),
      });
      (SwaggerModule.createDocument as jest.Mock).mockReturnValue({
        openapi: '3.0.0',
        paths: {},
      });
    });

    afterEach(() => {
      process.argv = originalArgv;
    });

    it('has the expected call shape', () => {
      expect(typeof _main).toBe('function');
      expect(main.length).toBe(0);
    });

    it('resolves and writes the generated document', async () => {
      await expect(main()).resolves.toBeUndefined();

      expect(NestFactory.create).toHaveBeenCalled();
      expect(SwaggerModule.createDocument).toHaveBeenCalled();
      expect(writeFileSync).toHaveBeenCalledWith(
        resolve(__dirname, '..', 'openapi.json'),
        expect.any(String),
      );
    });

    it('exits with code 1 when --format is invalid', async () => {
      process.argv = ['node', 'script', '--format', 'xml'];

      await expect(main()).rejects.toThrow('process.exit(1)');
      expect(exitSpy).toHaveBeenCalledWith(1);
      expect(writeFileSync).not.toHaveBeenCalled();
    });
  });
});