import { UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import { FeeSponsorshipController } from './fee-sponsorship.controller';
import { FeeSponsorshipService } from './fee-sponsorship.service';
import { FeeSponsorshipErrorCode } from './fee-sponsorship-error-codes';
import type { SponsorshipActor } from './domain/fee-sponsorship-budget.model';
import type { FeeSponsorshipBudgetResponse } from './dto/fee-sponsorship-budget-response.dto';

describe('FeeSponsorshipController.extractActor', () => {
  let controller: FeeSponsorshipController;

  beforeEach(() => {
    const service = {} as unknown as FeeSponsorshipService;
    controller = new FeeSponsorshipController(service);
  });

  const extractActor = (
    req: Partial<Request>,
    idempotencyKey?: string,
  ): SponsorshipActor =>
    (
      controller as unknown as {
        extractActor: (
          req: Request,
          idempotencyKey?: string,
        ) => SponsorshipActor;
      }
    ).extractActor(req as Request, idempotencyKey);

  it('holds the extractActor signature (req, idempotencyKey?) => SponsorshipActor', () => {
    const fn = (
      controller as unknown as {
        extractActor: (req: Request, idempotencyKey?: string) => SponsorshipActor;
      }
    ).extractActor;

    expect(typeof fn).toBe('function');
    expect(fn.length).toBe(2);
    expect(fn.constructor.name).toBe('Function');
  });

  it('derives the actor subject from the authenticated API key developer', () => {
    const req = {
      apiKeyContext: { developerId: 'dev-123' },
    } as unknown as Partial<Request>;

    const actor = extractActor(req, 'idem-1');

    expect(actor.subjectId).toBe('dev-123');
    expect(actor.role).toBe('owner');
    expect(actor.correlationId).toBe('idem-1');
  });

  it('does not trust client-supplied body or query identity fields', () => {
    const req = {
      apiKeyContext: { developerId: 'dev-123' },
      body: { developerId: 'attacker', subjectId: 'attacker' },
      query: { developerId: 'attacker', subjectId: 'attacker' },
    } as unknown as Partial<Request>;

    const actor = extractActor(req);

    expect(actor.subjectId).toBe('dev-123');
    expect(actor.subjectId).not.toBe('attacker');
  });

  it('rejects requests with no resolvable developer instead of using a placeholder', () => {
    const req = {} as unknown as Partial<Request>;

    expect(() => extractActor(req)).toThrow(UnauthorizedException);
    try {
      extractActor(req);
    } catch (err) {
      const response = (err as UnauthorizedException).getResponse() as {
        code: string;
      };
      expect(response.code).toBe(FeeSponsorshipErrorCode.UNATTRIBUTED_ACTOR);
    }
  });

  it('rejects requests whose developer id is empty or non-string', () => {
    const emptyReq = {
      apiKeyContext: { developerId: '' },
    } as unknown as Partial<Request>;
    const nonStringReq = {
      apiKeyContext: { developerId: 42 },
    } as unknown as Partial<Request>;

    expect(() => extractActor(emptyReq)).toThrow(UnauthorizedException);
    expect(() => extractActor(nonStringReq)).toThrow(UnauthorizedException);
  });

  it('returns the full SponsorshipActor value for an authorized request', () => {
    const req = {
      apiKeyContext: { developerId: 'dev-123' },
    } as unknown as Partial<Request>;

    expect(extractActor(req, 'idem-9')).toEqual({
      subjectId: 'dev-123',
      role: 'owner',
      correlationId: 'idem-9',
    });
  });

  it('throws UNATTRIBUTED_ACTOR for empty or unauthorized input', () => {
    const unauthorizedReq = {
      apiKeyContext: { developerId: '' },
    } as unknown as Partial<Request>;

    expect(() => extractActor(unauthorizedReq)).toThrow(UnauthorizedException);
    try {
      extractActor(unauthorizedReq);
    } catch (err) {
      const response = (err as UnauthorizedException).getResponse() as {
        code: string;
        message: string;
      };
      expect(response.code).toBe(FeeSponsorshipErrorCode.UNATTRIBUTED_ACTOR);
      expect(response.message).toBe(
        'Request is not attributable to an authenticated developer',
      );
    }
  });
});

describe('FeeSponsorshipController.toResponse', () => {
  let controller: FeeSponsorshipController;

  beforeEach(() => {
    const service = {} as unknown as FeeSponsorshipService;
    controller = new FeeSponsorshipController(service);
  });

  const toResponse = (budget: any): FeeSponsorshipBudgetResponse =>
    (
      controller as unknown as {
        toResponse: (budget: any) => FeeSponsorshipBudgetResponse;
      }
    ).toResponse(budget);

  it('holds the toResponse signature (budget: any) => FeeSponsorshipBudgetResponse', () => {
    const fn = (
      controller as unknown as {
        toResponse: (budget: any) => FeeSponsorshipBudgetResponse;
      }
    ).toResponse;

    expect(typeof fn).toBe('function');
    expect(fn.length).toBe(1);
    expect(fn.constructor.name).toBe('Function');
  });

  it('maps a budget to the response DTO shape', () => {
    const createdAt = new Date('2026-01-01T00:00:00.000Z');
    const updatedAt = new Date('2026-01-02T00:00:00.000Z');
    const budget = {
      id: 'budget-1',
      walletId: 'wallet-1',
      sponsorId: 'sponsor-1',
      limitAmount: '1000',
      remainingAmount: '500',
      assetCode: 'XLM',
      assetIssuer: null,
      network: 'testnet',
      status: 'active',
      note: 'note',
      createdAt,
      updatedAt,
    };

    expect(toResponse(budget)).toEqual({
      id: 'budget-1',
      walletId: 'wallet-1',
      sponsorId: 'sponsor-1',
      limitAmount: '1000',
      remainingAmount: '500',
      assetCode: 'XLM',
      assetIssuer: null,
      network: 'testnet',
      status: 'active',
      note: 'note',
      createdAt,
      updatedAt,
    });
  });

  it('throws for empty or unauthorized input', () => {
    expect(() => toResponse(undefined)).toThrow(TypeError);
    expect(() => toResponse(null)).toThrow(TypeError);
  });
});
