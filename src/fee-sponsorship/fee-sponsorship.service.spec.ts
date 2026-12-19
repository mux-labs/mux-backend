import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { FeeSponsorshipService } from './fee-sponsorship.service';
import {
  FeeSponsorshipBudget,
  FeeSponsorshipBudgetStatus,
  FeeSponsorshipNetwork,
  SponsorshipActor,
} from './domain/fee-sponsorship-budget.model';
import { FeeSponsorshipErrorCode } from './fee-sponsorship-error-codes';
import { CreateFeeSponsorshipBudgetDto } from './dto/create-fee-sponsorship-budget.dto';
import { UpdateFeeSponsorshipBudgetDto } from './dto/update-fee-sponsorship-budget.dto';

/**
 * Regression tests for FeeSponsorshipService.createBudget.
 *
 * These assert the invariants documented on createBudget:
 * - Caller must be the wallet owner or an authorized delegate/guardian.
 * - A wallet may have at most one active budget per network.
 * - Mainnet writes require the FEE_SPONSORSHIP_ENABLED flag.
 * - Idempotent under concurrent/replayed requests.
 * - Fail-closed on dependency outages.
 */
describe('FeeSponsorshipService.createBudget', () => {
  const walletId = 'wallet-1';
  const sponsorId = 'sponsor-1';

  let prisma: any;
  let metrics: { incrementCounter: jest.Mock };
  let service: FeeSponsorshipService;

  const ownerActor: SponsorshipActor = {
    actorId: walletId,
    correlationId: 'corr-1',
  } as SponsorshipActor;

  const baseDto = (
    overrides: Partial<CreateFeeSponsorshipBudgetDto> = {},
  ): CreateFeeSponsorshipBudgetDto =>
    ({
      walletId,
      sponsorId,
      limitAmount: '1000000',
      network: FeeSponsorshipNetwork.TESTNET,
      ...overrides,
    }) as CreateFeeSponsorshipBudgetDto;

  const storedBudget = (overrides: Record<string, unknown> = {}) => ({
    id: 'budget-1',
    walletId,
    sponsorId,
    limitAmount: '1000000',
    remainingAmount: '1000000',
    assetCode: null,
    assetIssuer: null,
    network: FeeSponsorshipNetwork.TESTNET,
    status: FeeSponsorshipBudgetStatus.ACTIVE,
    note: null,
    idempotencyKey: null,
    createdAt: new Date('2024-01-01T00:00:00Z'),
    updatedAt: new Date('2024-01-01T00:00:00Z'),
    ...overrides,
  });

  beforeEach(() => {
    delete process.env.FEE_SPONSORSHIP_ENABLED;
    prisma = {
      feeSponsorshipBudget: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue(storedBudget()),
      },
    };
    metrics = { incrementCounter: jest.fn() };
    service = new FeeSponsorshipService(prisma as any, metrics as any);
  });

  afterEach(() => {
    delete process.env.FEE_SPONSORSHIP_ENABLED;
  });

  it('creates an active budget for the wallet owner', async () => {
    const result = await service.createBudget(baseDto(), ownerActor);

    expect(prisma.feeSponsorshipBudget.create).toHaveBeenCalledTimes(1);
    const data = prisma.feeSponsorshipBudget.create.mock.calls[0][0].data;
    expect(data).toMatchObject({
      walletId,
      sponsorId,
      limitAmount: '1000000',
      remainingAmount: '1000000',
      network: FeeSponsorshipNetwork.TESTNET,
      status: FeeSponsorshipBudgetStatus.ACTIVE,
    });
    expect(result.id).toBe('budget-1');
    expect(metrics.incrementCounter).toHaveBeenCalledWith(
      'fee_sponsorship.budget_created',
      1,
    );
  });

  it('rejects a caller who is not the wallet owner or an authorized delegate', async () => {
    const stranger: SponsorshipActor = {
      actorId: 'someone-else',
      correlationId: 'corr-2',
    } as SponsorshipActor;

    await expect(service.createBudget(baseDto(), stranger)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(prisma.feeSponsorshipBudget.create).not.toHaveBeenCalled();
  });

  it('denies mainnet writes when FEE_SPONSORSHIP_ENABLED is not set', async () => {
    await expect(
      service.createBudget(
        baseDto({ network: FeeSponsorshipNetwork.MAINNET }),
        ownerActor,
      ),
    ).rejects.toMatchObject({
      response: expect.objectContaining({
        code: FeeSponsorshipErrorCode.FEATURE_FLAG_DISABLED,
      }),
    });
    expect(prisma.feeSponsorshipBudget.create).not.toHaveBeenCalled();
  });

  it('allows mainnet writes when FEE_SPONSORSHIP_ENABLED is truthy', async () => {
    process.env.FEE_SPONSORSHIP_ENABLED = 'true';
    prisma.feeSponsorshipBudget.create.mockResolvedValue(
      storedBudget({ network: FeeSponsorshipNetwork.MAINNET }),
    );

    const result = await service.createBudget(
      baseDto({ network: FeeSponsorshipNetwork.MAINNET }),
      ownerActor,
    );

    expect(prisma.feeSponsorshipBudget.create).toHaveBeenCalledTimes(1);
    expect(result.network).toBe(FeeSponsorshipNetwork.MAINNET);
  });

  it('rejects a second active budget for the same wallet and network', async () => {
    prisma.feeSponsorshipBudget.findFirst.mockResolvedValue(storedBudget());

    await expect(service.createBudget(baseDto(), ownerActor)).rejects.toMatchObject({
      response: expect.objectContaining({
        code: FeeSponsorshipErrorCode.BUDGET_ALREADY_EXISTS,
      }),
    });
    expect(prisma.feeSponsorshipBudget.create).not.toHaveBeenCalled();
  });

  it('returns the stored budget on a replayed idempotency key', async () => {
    const replayed = storedBudget({ id: 'budget-replay', idempotencyKey: 'key-1' });
    prisma.feeSponsorshipBudget.findFirst.mockResolvedValue(replayed);

    const result = await service.createBudget(
      baseDto({ idempotencyKey: 'key-1' }),
      ownerActor,
    );

    expect(result.id).toBe('budget-replay');
    expect(prisma.feeSponsorshipBudget.create).not.toHaveBeenCalled();
  });

  it('resolves a concurrent create race to the winner when the key matches', async () => {
    const winner = storedBudget({ id: 'budget-winner', idempotencyKey: 'key-1' });
    // First findFirst (active check) misses; the replay lookup after the race finds the winner.
    prisma.feeSponsorshipBudget.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(winner);
    prisma.feeSponsorshipBudget.create.mockRejectedValue(
      Object.assign(new Error('unique'), { code: 'P2002' }),
    );

    const result = await service.createBudget(
      baseDto({ idempotencyKey: 'key-1' }),
      ownerActor,
    );

    expect(result.id).toBe('budget-winner');
  });

  it('fails closed with 503 when the store is unavailable', async () => {
    prisma.feeSponsorshipBudget.findFirst.mockRejectedValue(
      Object.assign(new Error('connection refused'), { code: 'P1001' }),
    );

    await expect(service.createBudget(baseDto(), ownerActor)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(prisma.feeSponsorshipBudget.create).not.toHaveBeenCalled();
  });

  describe('signature and guard contract', () => {
    it('keeps the createBudget(dto, actor) call shape and returns a budget', async () => {
      // Compile-time pin: fails to type-check if the signature is widened or changed.
      const createBudget: (
        dto: CreateFeeSponsorshipBudgetDto,
        actor: SponsorshipActor,
      ) => Promise<FeeSponsorshipBudget> = service.createBudget.bind(service);

      expect(createBudget.length).toBe(2);

      const result = await createBudget(baseDto(), ownerActor);

      expect(result).toMatchObject({
        id: 'budget-1',
        walletId,
        sponsorId,
        network: FeeSponsorshipNetwork.TESTNET,
        status: FeeSponsorshipBudgetStatus.ACTIVE,
      });
    });

    it('rejects empty input with INVALID_INPUT', async () => {
      const emptyDto = {} as CreateFeeSponsorshipBudgetDto;

      await expect(
        service.createBudget(emptyDto, ownerActor),
      ).rejects.toMatchObject({
        response: expect.objectContaining({
          code: FeeSponsorshipErrorCode.INVALID_INPUT,
        }),
      });
      expect(prisma.feeSponsorshipBudget.create).not.toHaveBeenCalled();
    });

    it('rejects an unauthorized actor with NOT_AUTHORIZED', async () => {
      const unauthorized: SponsorshipActor = {
        subjectId: 'someone-else',
        role: 'api-key',
        correlationId: 'corr-3',
      };

      await expect(
        service.createBudget(baseDto(), unauthorized),
      ).rejects.toMatchObject({
        response: expect.objectContaining({
          code: FeeSponsorshipErrorCode.NOT_AUTHORIZED,
        }),
      });
      expect(prisma.feeSponsorshipBudget.create).not.toHaveBeenCalled();
    });
  });
});

/**
 * Regression tests for FeeSponsorshipService.enforceAuthorization.
 *
 * These assert the invariants documented on enforceAuthorization:
 * - Deny-by-default: only the wallet owner or an authorized delegate/guardian
 *   may manage fee sponsorship budgets.
 * - When sponsorId is given, the authenticated actor must be that sponsor.
 * - The actor is never taken from the request body.
 */
describe('FeeSponsorshipService.enforceAuthorization', () => {
  const walletId = 'wallet-1';
  const sponsorId = 'sponsor-1';

  let prisma: any;
  let metrics: { incrementCounter: jest.Mock };
  let service: FeeSponsorshipService;

  const actor = (actorId: string): SponsorshipActor =>
    ({ actorId, correlationId: 'corr-auth' }) as SponsorshipActor;

  beforeEach(() => {
    prisma = {
      feeSponsorshipBudget: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn(),
      },
    };
    metrics = { incrementCounter: jest.fn() };
    service = new FeeSponsorshipService(prisma as any, metrics as any);
  });

  it('authorizes the wallet owner', () => {
    expect(() =>
      (service as any).enforceAuthorization(walletId, actor(walletId)),
    ).not.toThrow();
  });

  it('authorizes an authorized delegate/guardian of the wallet', () => {
    const delegate = actor('delegate-1');
    jest
      .spyOn(service as any, 'isAuthorizedDelegate')
      .mockReturnValue(true);

    expect(() =>
      (service as any).enforceAuthorization(walletId, delegate),
    ).not.toThrow();
  });

  it('rejects an unauthorized actor with ForbiddenException', () => {
    const stranger = actor('someone-else');
    jest
      .spyOn(service as any, 'isAuthorizedDelegate')
      .mockReturnValue(false);

    expect(() =>
      (service as any).enforceAuthorization(walletId, stranger),
    ).toThrow(ForbiddenException);
  });

  it('rejects an empty actor id with ForbiddenException', () => {
    const empty = actor('');
    jest
      .spyOn(service as any, 'isAuthorizedDelegate')
      .mockReturnValue(false);

    expect(() =>
      (service as any).enforceAuthorization(walletId, empty),
    ).toThrow(ForbiddenException);
  });

  it('rejects when sponsorId is given and the actor is not that sponsor', () => {
    const stranger = actor('someone-else');
    jest
      .spyOn(service as any, 'isAuthorizedDelegate')
      .mockReturnValue(false);

    expect(() =>
      (service as any).enforceAuthorization(
        walletId,
        stranger,
        'corr-auth',
        sponsorId,
      ),
    ).toThrow(ForbiddenException);
  });

  it('holds the enforceAuthorization signature and guard behavior', () => {
    const fn = (service as any).enforceAuthorization as (
      walletId: string,
      actor: SponsorshipActor,
      correlationId: string,
      sponsorId?: string,
    ) => void;

    expect(typeof fn).toBe('function');
    expect(fn.length).toBe(3);

    const stranger = actor('someone-else');
    jest
      .spyOn(service as any, 'isAuthorizedDelegate')
      .mockReturnValue(false);

    expect(() =>
      fn(walletId, stranger, 'corr-auth', sponsorId),
    ).toThrow(ForbiddenException);
  });
});

/**
 * Regression tests for FeeSponsorshipService.isFeeSponsorshipEnabled.
 *
 * These hold the no-arg signature and the fail-closed guard:
 * - The method takes no arguments and returns a boolean.
 * - Any value other than an explicit truthy flag keeps fee sponsorship disabled.
 */
describe('FeeSponsorshipService.isFeeSponsorshipEnabled', () => {
  let prisma: any;
  let metrics: { incrementCounter: jest.Mock };
  let service: FeeSponsorshipService;
  const originalFlag = process.env.FEE_SPONSORSHIP_ENABLED;

  beforeEach(() => {
    prisma = {
      feeSponsorshipBudget: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn(),
      },
    };
    metrics = { incrementCounter: jest.fn() };
    service = new FeeSponsorshipService(prisma as any, metrics as any);
    delete process.env.FEE_SPONSORSHIP_ENABLED;
  });

  afterEach(() => {
    if (originalFlag === undefined) {
      delete process.env.FEE_SPONSORSHIP_ENABLED;
    } else {
      process.env.FEE_SPONSORSHIP_ENABLED = originalFlag;
    }
  });

  it('holds the no-arg signature returning a boolean', () => {
    const fn = service.isFeeSponsorshipEnabled as () => boolean;

    expect(typeof fn).toBe('function');
    expect(fn.length).toBe(0);
    expect(typeof fn()).toBe('boolean');
  });

  it('fails closed (returns false) when the flag is unset or empty', () => {
    expect(service.isFeeSponsorshipEnabled()).toBe(false);

    process.env.FEE_SPONSORSHIP_ENABLED = '';
    expect(service.isFeeSponsorshipEnabled()).toBe(false);
  });

  it('fails closed (returns false) for unauthorized/unknown flag values', () => {
    for (const value of ['false', '0', 'yes', 'TRUE', ' true', 'enabled']) {
      process.env.FEE_SPONSORSHIP_ENABLED = value;
      expect(service.isFeeSponsorshipEnabled()).toBe(false);
    }
  });

  it('returns true only for explicit truthy flag values', () => {
    process.env.FEE_SPONSORSHIP_ENABLED = 'true';
    expect(service.isFeeSponsorshipEnabled()).toBe(true);

    process.env.FEE_SPONSORSHIP_ENABLED = '1';
    expect(service.isFeeSponsorshipEnabled()).toBe(true);
  });
});

/**
 * Regression tests for FeeSponsorshipService.updateBudget.
 *
 * These hold the updateBudget(budgetId, dto, actor) call shape and the
 * deny-by-default guard:
 * - The signature is not widened; the call shape is (budgetId, dto, actor).
 * - An unauthorized actor is rejected with NOT_AUTHORIZED before any write.
 * - Empty input is rejected with BUDGET_NOT_FOUND when the budget is missing.
 */
describe('FeeSponsorshipService.updateBudget', () => {
  const budgetId = 'budget-1';

  const walletId = 'wallet-1';
  const sponsorId = 'sponsor-1';

  let prisma: any;
  let metrics: { incrementCounter: jest.Mock };
  let service: FeeSponsorshipService;

  const ownerActor: SponsorshipActor = {
    subjectId: sponsorId,
    role: 'owner',
    correlationId: 'corr-update',
  };

  const storedBudget = (overrides: Record<string, unknown> = {}) => ({
    id: budgetId,
  const walletId = 'wallet-1';
  const sponsorId = 'sponsor-1';

  let prisma: any;
  let metrics: { incrementCounter: jest.Mock };
  let service: FeeSponsorshipService;

  const ownerActor: SponsorshipActor = {
    subjectId: sponsorId,
    role: 'owner',
    correlationId: 'corr-close',
  };

  const storedBudget = (overrides: Record<string, unknown> = {}) => ({
    id: budgetId,
    walletId,
    sponsorId,
    limitAmount: '1000000',
    remainingAmount: '1000000',
    assetCode: null,
    assetIssuer: null,
    network: FeeSponsorshipNetwork.TESTNET,
    status: FeeSponsorshipBudgetStatus.ACTIVE,
    note: null,
    idempotencyKey: null,
    createdAt: new Date('2024-01-01T00:00:00Z'),
    updatedAt: new Date('2024-01-01T00:00:00Z'),
    deletedAt: null,
    ...overrides,
  });

  beforeEach(() => {
    prisma = {
      feeSponsorshipBudget: {
        findUnique: jest.fn().mockResolvedValue(null),
        update: jest.fn(),
      },
    };
    metrics = { incrementCounter: jest.fn() };
    service = new FeeSponsorshipService(prisma as any, metrics as any);
  });

  it('keeps the updateBudget(budgetId, dto, actor) call shape and returns a budget', async () => {
    // Compile-time pin: fails to type-check if the signature is widened or changed.
    const updateBudget: (
      budgetId: string,
      dto: UpdateFeeSponsorshipBudgetDto,
      actor: SponsorshipActor,
    ) => Promise<FeeSponsorshipBudget> = service.updateBudget.bind(service);

    expect(updateBudget.length).toBe(3);

    const dto: UpdateFeeSponsorshipBudgetDto = { note: 'updated note' };
    const result = await updateBudget(budgetId, dto, ownerActor);

    expect(prisma.feeSponsorshipBudget.findUnique).toHaveBeenCalledWith({
      where: { id: budgetId },
    });
    expect(prisma.feeSponsorshipBudget.update).toHaveBeenCalledWith({
      where: { id: budgetId },
      data: { note: 'updated note' },
    });
    expect(result).toMatchObject({
      id: budgetId,
      walletId,
      sponsorId,
      status: FeeSponsorshipBudgetStatus.ACTIVE,
    });
  });

  it('holds the findActiveBudget signature and call shape', async () => {
    const fn = (service as any).findActiveBudget as (
      walletId: string,
      network: FeeSponsorshipNetwork,
    ) => Promise<unknown>;

    expect(typeof fn).toBe('function');
    expect(fn.length).toBe(2);

    await fn(walletId, FeeSponsorshipNetwork.TESTNET);

    expect(prisma.feeSponsorshipBudget.findFirst).toHaveBeenCalledTimes(1);
    expect(prisma.feeSponsorshipBudget.findFirst).toHaveBeenCalledWith({
      where: {
        walletId,
        network: FeeSponsorshipNetwork.TESTNET,
        status: FeeSponsorshipBudgetStatus.ACTIVE,
        deletedAt: null,
      },
    });
  });

  it('returns null when no active budget matches', async () => {
    const result = await (service as any).findActiveBudget(
      walletId,
      FeeSponsorshipNetwork.TESTNET,
    );

    expect(result).toBeNull();
  });

  it('returns the domain budget when an active budget matches', async () => {
    prisma.feeSponsorshipBudget.findFirst.mockResolvedValue(storedBudget());

    const result = await (service as any).findActiveBudget(
      walletId,
      FeeSponsorshipNetwork.TESTNET,
    );

    expect(result).toMatchObject({
      id: 'budget-1',
      walletId,
      network: FeeSponsorshipNetwork.TESTNET,
      status: FeeSponsorshipBudgetStatus.ACTIVE,
    });
  });

  it('returns null for an empty wallet id and still scopes the lookup', async () => {
    const result = await (service as any).findActiveBudget(
      '',
      FeeSponsorshipNetwork.TESTNET,
    );

    expect(result).toBeNull();
    expect(prisma.feeSponsorshipBudget.findFirst).toHaveBeenCalledWith({
      where: {
        walletId: '',
        network: FeeSponsorshipNetwork.TESTNET,
        status: FeeSponsorshipBudgetStatus.ACTIVE,
        deletedAt: null,
      },
    });
  });

  it('scopes the lookup to the caller wallet for unauthorized input', async () => {
    const strangerWalletId = 'wallet-stranger';

    const result = await (service as any).findActiveBudget(
      strangerWalletId,
      FeeSponsorshipNetwork.MAINNET,
    );

    // The guard is the walletId/network scope in the where clause: the query
    // must carry the caller's walletId, never a wildcard.
    expect(result).toBeNull();
    expect(prisma.feeSponsorshipBudget.findFirst).toHaveBeenCalledWith({
      where: {
        walletId: strangerWalletId,
        network: FeeSponsorshipNetwork.MAINNET,
        status: FeeSponsorshipBudgetStatus.ACTIVE,
        deletedAt: null,
      },
    });
  });

  it('rejects an empty budget id with 404 BUDGET_NOT_FOUND', async () => {
    await expect(service.closeBudget('', ownerActor)).rejects.toMatchObject({
      response: expect.objectContaining({
        code: FeeSponsorshipErrorCode.BUDGET_NOT_FOUND,
      }),
    });
    expect(prisma.feeSponsorshipBudget.update).not.toHaveBeenCalled();
  });

  it('rejects an unauthorized actor with 403 NOT_AUTHORIZED', async () => {
    prisma.feeSponsorshipBudget.findUnique.mockResolvedValue(storedBudget());

    const stranger: SponsorshipActor = {
      subjectId: 'someone-else',
      role: 'owner',
      correlationId: 'corr-close',
    };

    await expect(
      service.closeBudget('budget-1', stranger),
    ).rejects.toMatchObject({
      response: expect.objectContaining({
        code: FeeSponsorshipErrorCode.NOT_AUTHORIZED,
      }),
    });
    expect(prisma.feeSponsorshipBudget.update).not.toHaveBeenCalled();
  });

  it('rejects empty input for a missing budget with BUDGET_NOT_FOUND', async () => {
    prisma.feeSponsorshipBudget.findUnique.mockResolvedValue(null);

    await expect(
      service.updateBudget(budgetId, {} as UpdateFeeSponsorshipBudgetDto, ownerActor),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.feeSponsorshipBudget.update).not.toHaveBeenCalled();
  });

  it('closes an active budget for the sponsor', async () => {
    prisma.feeSponsorshipBudget.findUnique.mockResolvedValue(storedBudget());
    prisma.feeSponsorshipBudget.update.mockResolvedValue(
      storedBudget({
        status: FeeSponsorshipBudgetStatus.CLOSED,
        remainingAmount: '0',
      }),
    );

    const result = await service.closeBudget('budget-1', ownerActor);

    expect(result.status).toBe(FeeSponsorshipBudgetStatus.CLOSED);
    expect(result.remainingAmount).toBe('0');
  });
});

/**
 * Regression tests for FeeSponsorshipService.validateCreateDto.
 *
 * These hold the private validateCreateDto signature and its guard:
 * - validateCreateDto(dto: CreateFeeSponsorshipBudgetDto): void
 * - Empty or unauthorized input fails with 400 INVALID_INPUT.
 */
describe('FeeSponsorshipService.validateCreateDto', () => {
  let prisma: any;
  let metrics: { incrementCounter: jest.Mock };
  let service: FeeSponsorshipService;

  const validDto = (
    overrides: Partial<CreateFeeSponsorshipBudgetDto> = {},
  ): CreateFeeSponsorshipBudgetDto =>
    ({
      walletId: 'wallet-1',
      sponsorId: 'sponsor-1',
      limitAmount: '1000000',
      network: FeeSponsorshipNetwork.TESTNET,
      ...overrides,
    }) as CreateFeeSponsorshipBudgetDto;

  beforeEach(() => {
    prisma = {
      feeSponsorshipBudget: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn(),
      },
    };
    metrics = { incrementCounter: jest.fn() };
    service = new FeeSponsorshipService(prisma as any, metrics as any);
  });

  it('holds the validateCreateDto signature', () => {
    const fn = (service as any).validateCreateDto as (
      dto: CreateFeeSponsorshipBudgetDto,
    ) => void;

    expect(typeof fn).toBe('function');
    expect(fn.length).toBe(1);
  });

  it('accepts a valid create DTO without throwing', () => {
    expect(() => (service as any).validateCreateDto(validDto())).not.toThrow();
  });

  it('rejects an empty DTO with 400 INVALID_INPUT', () => {
    expect(() =>
      (service as any).validateCreateDto({} as CreateFeeSponsorshipBudgetDto),
    ).toThrow(BadRequestException);
    expect(() =>
      (service as any).validateCreateDto({} as CreateFeeSponsorshipBudgetDto),
    ).toThrow(
      expect.objectContaining({
        response: expect.objectContaining({
          code: FeeSponsorshipErrorCode.INVALID_INPUT,
        }),
      }),
    );
  });

  it('rejects an unauthorized (empty walletId) input with 400 INVALID_INPUT', () => {
    expect(() =>
      (service as any).validateCreateDto(validDto({ walletId: '' })),
    ).toThrow(
      expect.objectContaining({
        response: expect.objectContaining({
          code: FeeSponsorshipErrorCode.INVALID_INPUT,
        }),
      }),
    );
  });

  it('rejects a non-positive limitAmount with 400 INVALID_INPUT', () => {
    expect(() =>
      (service as any).validateCreateDto(validDto({ limitAmount: '0' })),
    ).toThrow(
      expect.objectContaining({
        response: expect.objectContaining({
          code: FeeSponsorshipErrorCode.INVALID_INPUT,
        }),
      }),
    );
  });
  });
});
