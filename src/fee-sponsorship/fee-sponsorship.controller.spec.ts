import { UnauthorizedException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import type { Request } from 'express';
import { FeeSponsorshipController } from './fee-sponsorship.controller';
import { FeeSponsorshipService } from './fee-sponsorship.service';
import { FeeSponsorshipErrorCode } from './fee-sponsorship-error-codes';
import { ApiKeyGuard } from '../api-keys/api-key.guard';
import { CreateFeeSponsorshipBudgetDto } from './dto/create-fee-sponsorship-budget.dto';
import { FeeSponsorshipBudgetResponse } from './dto/fee-sponsorship-budget-response.dto';

describe('FeeSponsorshipController.extractActor', () => {
  let controller: FeeSponsorshipController;

  beforeEach(() => {
    const service = {} as unknown as FeeSponsorshipService;
    controller = new FeeSponsorshipController(service);
  });

  const extractActor = (
    req: Partial<Request>,
    idempotencyKey?: string,
  ) =>
    (
      controller as unknown as {
        extractActor: (
          req: Request,
          idempotencyKey?: string,
        ) => { subjectId: string; role: string; correlationId?: string };
      }
    ).extractActor(req as Request, idempotencyKey);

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
});

describe('FeeSponsorshipController.getBudget', () => {
  let controller: FeeSponsorshipController;
  let getBudgetService: jest.Mock;

  const budget = {
    id: 'budget-1',
    walletId: 'wallet-1',
    sponsorId: 'dev-123',
    limitAmount: '1000',
    remainingAmount: '1000',
    assetCode: null,
    assetIssuer: null,
    network: 'TESTNET',
    status: 'ACTIVE',
    note: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    deletedAt: null,
  };

  beforeEach(() => {
    getBudgetService = jest.fn().mockResolvedValue(budget);
    const service = {
      getBudget: getBudgetService,
    } as unknown as FeeSponsorshipService;
    controller = new FeeSponsorshipController(service);
  });

  it('keeps the (id, idempotencyKey, req) signature and returns the mapped budget', async () => {
    // Compile-time guard: the parameter list and return type must not widen.
    const getBudget: (
      id: string,
      idempotencyKey: string | undefined,
      req: Request,
    ) => Promise<FeeSponsorshipBudgetResponse> =
      controller.getBudget.bind(controller);
    expect(getBudget).toBeDefined();
    expect(controller.getBudget.length).toBe(3);

    const req = {
      apiKeyContext: { developerId: 'dev-123' },
    } as unknown as Request;

    const result = await controller.getBudget('budget-1', 'idem-1', req);

    expect(getBudgetService).toHaveBeenCalledTimes(1);
    expect(getBudgetService).toHaveBeenCalledWith('budget-1', {
      subjectId: 'dev-123',
      role: 'owner',
      correlationId: 'idem-1',
    });
    expect(result).toEqual(
      expect.objectContaining({ id: 'budget-1', walletId: 'wallet-1' }),
    );
  });

  it('rejects unauthorized input before calling the service', async () => {
    const req = {} as unknown as Request;

    await expect(
      controller.getBudget('budget-1', undefined, req),
    ).rejects.toThrow(UnauthorizedException);
    try {
      await controller.getBudget('budget-1', undefined, req);
    } catch (err) {
      const response = (err as UnauthorizedException).getResponse() as {
        code: string;
      };
      expect(response.code).toBe(FeeSponsorshipErrorCode.UNATTRIBUTED_ACTOR);
    }
    expect(getBudgetService).not.toHaveBeenCalled();
  });

  it('rejects an empty id with the unattributed-actor guard intact', async () => {
    const req = {
      apiKeyContext: { developerId: '' },
    } as unknown as Request;

    await expect(controller.getBudget('', undefined, req)).rejects.toThrow(
      UnauthorizedException,
    );
    expect(getBudgetService).not.toHaveBeenCalled();
  });
});

describe('FeeSponsorshipController.closeBudget', () => {
  let controller: FeeSponsorshipController;
  let closeBudgetService: jest.Mock;

  const budget = {
    id: 'budget-1',
    walletId: 'wallet-1',
    sponsorId: 'dev-123',
    limitAmount: '1000000',
    remainingAmount: '1000000',
    assetCode: null,
    assetIssuer: null,
    network: 'TESTNET',
    status: 'CLOSED',
    note: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    deletedAt: null,
  };

  beforeEach(() => {
    closeBudgetService = jest.fn().mockResolvedValue(budget);
    const service = {
      closeBudget: closeBudgetService,
    } as unknown as FeeSponsorshipService;
    controller = new FeeSponsorshipController(service);
  });

  it('keeps the (id, body, req) signature and returns the mapped budget', async () => {
    // Compile-time guard: the parameter list and return type must not widen.
    const closeBudget: (
      id: string,
      body: { idempotencyKey?: string },
      req: Request,
    ) => Promise<FeeSponsorshipBudgetResponse> =
      controller.closeBudget.bind(controller);
    expect(closeBudget).toBeDefined();
    expect(controller.closeBudget.length).toBe(3);
  });

  it('keeps the exact (body, req) signature and Promise<FeeSponsorshipBudgetResponse> return type', () => {
    // Compile-time guard: fails to typecheck if the signature is widened or changed.
    const createBudget: (
      body: CreateFeeSponsorshipBudgetDto,
      req: Request,
    ) => Promise<FeeSponsorshipBudgetResponse> =
      controller.createBudget.bind(controller);

    expect(typeof createBudget).toBe('function');
    expect(controller.createBudget.length).toBe(2);
  });

  it('is guarded by ApiKeyGuard', () => {
    const guards = Reflect.getMetadata(
      GUARDS_METADATA,
      FeeSponsorshipController.prototype.createBudget,
    ) as unknown[] | undefined;

    expect(guards).toBeDefined();
    expect(guards).toContain(ApiKeyGuard);
  });

  it('passes the body and the actor derived from req to the service and returns the mapped response', async () => {
    const body = {
      walletId: 'wallet-1',
      sponsorId: 'dev-123',
      limitAmount: '1000',
      idempotencyKey: 'idem-1',
    } as unknown as CreateFeeSponsorshipBudgetDto;
    const req = {
      apiKeyContext: { developerId: 'dev-123' },
    } as unknown as Request;

    const result = await controller.createBudget(body, req);

    expect(createBudgetMock).toHaveBeenCalledTimes(1);
    expect(createBudgetMock).toHaveBeenCalledWith(body, {
      subjectId: 'dev-123',
      role: 'owner',
      correlationId: 'idem-1',
    });
    expect(result).toEqual({
      id: 'budget-1',
      walletId: 'wallet-1',
      sponsorId: 'dev-123',
      limitAmount: '1000',
      remainingAmount: '1000',
      assetCode: null,
      assetIssuer: null,
      network: 'TESTNET',
      status: 'ACTIVE',
      note: null,
      createdAt: budget.createdAt,
      updatedAt: budget.updatedAt,
    });
  });

  it('rejects unauthorized input (no authenticated developer) without calling the service', async () => {
    const body = {} as unknown as CreateFeeSponsorshipBudgetDto;
    const req = {} as unknown as Request;

    await expect(controller.createBudget(body, req)).rejects.toThrow(
      UnauthorizedException,
    );
    expect(createBudgetMock).not.toHaveBeenCalled();
  });

  it('rejects empty input (empty developer id) with the unattributed actor error code', async () => {
    const body = {} as unknown as CreateFeeSponsorshipBudgetDto;
    const req = {
      apiKeyContext: { developerId: '' },
    } as unknown as Request;

    await expect(controller.createBudget(body, req)).rejects.toMatchObject({
      response: { code: FeeSponsorshipErrorCode.UNATTRIBUTED_ACTOR },
    });
    expect(createBudgetMock).not.toHaveBeenCalled();
  });
});
