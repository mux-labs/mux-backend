import { Test, TestingModule } from '@nestjs/testing';
import { FeeSponsorshipService } from '../src/fee-sponsorship/fee-sponsorship.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { MetricsService } from '../src/common/metrics/metrics.service';
import {
  FeeSponsorshipBudget,
  FeeSponsorshipBudgetStatus,
  FeeSponsorshipNetwork,
  SponsorshipActor,
} from '../src/fee-sponsorship/domain/fee-sponsorship-budget.model';
import {
  CreateFeeSponsorshipBudgetDto,
} from '../src/fee-sponsorship/dto/create-fee-sponsorship-budget.dto';
import {
  UpdateFeeSponsorshipBudgetDto,
} from '../src/fee-sponsorship/dto/update-fee-sponsorship-budget.dto';
import {
  FeeSponsorshipErrorCode,
} from '../src/fee-sponsorship/fee-sponsorship-error-codes';
import {
  ForbiddenException,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { FeeSponsorshipController } from '../src/fee-sponsorship/fee-sponsorship.controller';

describe('FeeSponsorshipService', () => {
  let service: FeeSponsorshipService;
  let mockPrisma: Partial<PrismaService>;
  let mockMetrics: Partial<MetricsService>;

  const mockActor = {
    subjectId: 'user-123',
    role: 'owner' as const,
    correlationId: 'corr-123',
  };

  const mockBudgetRecord = {
    id: 'budget-1',
    walletId: 'wallet-1',
    sponsorId: 'sponsor-1',
    limitAmount: '1000000',
    remainingAmount: '1000000',
    assetCode: null,
    assetIssuer: null,
    network: FeeSponsorshipNetwork.TESTNET,
    status: FeeSponsorshipBudgetStatus.ACTIVE,
    note: null,
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
    deletedAt: null,
  };

  beforeEach(async () => {
    mockPrisma = {
      feeSponsorshipBudget: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
    };

    mockMetrics = {
      incrementCounter: jest.fn(),
    };

    const moduleFixture: TestingModule = await Test.createTestingModule({
      providers: [
        FeeSponsorshipService,
        {
          provide: PrismaService,
          useValue: mockPrisma,
        },
        {
          provide: MetricsService,
          useValue: mockMetrics,
        },
      ],
    }).compile();

    service = moduleFixture.get<FeeSponsorshipService>(FeeSponsorshipService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('createBudget', () => {
    const validDto: CreateFeeSponsorshipBudgetDto = {
      walletId: 'wallet-1',
      sponsorId: 'sponsor-1',
      limitAmount: '1000000',
      network: FeeSponsorshipNetwork.TESTNET,
    };

    it('should create a budget successfully', async () => {
      (mockPrisma.feeSponsorshipBudget!.findFirst as jest.Mock).mockResolvedValue(null);
      (mockPrisma.feeSponsorshipBudget!.create as jest.Mock).mockResolvedValue(mockBudgetRecord);

      const result = await service.createBudget(validDto, mockActor);

      expect(result).toBeDefined();
      expect(result.walletId).toBe('wallet-1');
      expect(result.limitAmount).toBe('1000000');
      expect(result.remainingAmount).toBe('1000000');
      expect(result.status).toBe(FeeSponsorshipBudgetStatus.ACTIVE);
    });

    it('should reject when walletId is missing', async () => {
      const dto = { ...validDto, walletId: '' };
      await expect(service.createBudget(dto, mockActor)).rejects.toThrow(BadRequestException);
    });

    it('should reject when sponsorId is missing', async () => {
      const dto = { ...validDto, sponsorId: '' };
      await expect(service.createBudget(dto, mockActor)).rejects.toThrow(BadRequestException);
    });

    it('should reject when limitAmount is not positive', async () => {
      const dto = { ...validDto, limitAmount: '-100' };
      await expect(service.createBudget(dto, mockActor)).rejects.toThrow(BadRequestException);
    });

    it('should reject when a budget already exists for the wallet+network', async () => {
      (mockPrisma.feeSponsorshipBudget!.findFirst as jest.Mock).mockResolvedValue(mockBudgetRecord);

      await expect(service.createBudget(validDto, mockActor)).rejects.toThrow(ConflictException);
    });

    it('should deny mainnet when FEE_SPONSORSHIP_ENABLED is not set', async () => {
      const mainnetDto: CreateFeeSponsorshipBudgetDto = {
        walletId: 'wallet-1',
        sponsorId: 'sponsor-1',
        limitAmount: '1000000',
        network: FeeSponsorshipNetwork.MAINNET,
      };

      await expect(service.createBudget(mainnetDto, mockActor)).rejects.toThrow(ForbiddenException);
    });

    it('should allow mainnet when FEE_SPONSORSHIP_ENABLED is set', async () => {
      process.env.FEE_SPONSORSHIP_ENABLED = 'true';
      (mockPrisma.feeSponsorshipBudget!.findFirst as jest.Mock).mockResolvedValue(null);
      (mockPrisma.feeSponsorshipBudget!.create as jest.Mock).mockResolvedValue(mockBudgetRecord);

      const mainnetDto: CreateFeeSponsorshipBudgetDto = {
        walletId: 'wallet-1',
        sponsorId: 'sponsor-1',
        limitAmount: '1000000',
        network: FeeSponsorshipNetwork.MAINNET,
      };

      const result = await service.createBudget(mainnetDto, mockActor);
      expect(result).toBeDefined();

      delete process.env.FEE_SPONSORSHIP_ENABLED;
    });

    it('should reject unauthorized actor roles', async () => {
      const unauthorizedActor = { ...mockActor, role: 'api-key' };
      await expect(
        service.createBudget(validDto, unauthorizedActor),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should return 503 on DB dependency failure', async () => {
      (mockPrisma.feeSponsorshipBudget!.findFirst as jest.Mock).mockResolvedValue(null);
      (mockPrisma.feeSponsorshipBudget!.create as jest.Mock).mockRejectedValue(
        new Prisma.PrismaClientInitializationError('connection refused', 'query'),
      );

      await expect(service.createBudget(validDto, mockActor)).rejects.toThrow(ServiceUnavailableException);
    });

    it('should handle P2002 unique constraint race', async () => {
      (mockPrisma.feeSponsorshipBudget!.findFirst as jest.Mock).mockResolvedValue(null);
      (mockPrisma.feeSponsorshipBudget!.create as jest.Mock).mockRejectedValue({
        code: 'P2002',
        message: 'Unique constraint failed',
      });

      // The service should throw ServiceUnavailableException for DB failures
      await expect(service.createBudget(validDto, mockActor)).rejects.toThrow(ServiceUnavailableException);
    });
  });

  describe('getBudget', () => {
    it('should return a budget by ID', async () => {
      (mockPrisma.feeSponsorshipBudget!.findUnique as jest.Mock).mockResolvedValue(mockBudgetRecord);

      const result = await service.getBudget('budget-1', mockActor);

      expect(result).toBeDefined();
      expect(result.id).toBe('budget-1');
    });

    it('should throw NotFoundException for non-existent budget', async () => {
      (mockPrisma.feeSponsorshipBudget!.findUnique as jest.Mock).mockResolvedValue(null);

      await expect(service.getBudget('nonexistent', mockActor)).rejects.toThrow(NotFoundException);
    });

    it('should keep the (budgetId: string, actor: SponsorshipActor) call shape', () => {
      const getBudget: (
        budgetId: string,
        actor: SponsorshipActor,
      ) => Promise<FeeSponsorshipBudget> = service.getBudget.bind(service);

      expect(getBudget.length).toBe(2);
    });

    it('should throw NotFoundException with BUDGET_NOT_FOUND for an empty budgetId', async () => {
      (mockPrisma.feeSponsorshipBudget!.findUnique as jest.Mock).mockResolvedValue(null);

      await expect(service.getBudget('', mockActor)).rejects.toMatchObject({
        response: {
          code: FeeSponsorshipErrorCode.BUDGET_NOT_FOUND,
        },
      });
    });

    it('should throw ForbiddenException with NOT_AUTHORIZED for an unauthorized actor', async () => {
      (mockPrisma.feeSponsorshipBudget!.findUnique as jest.Mock).mockResolvedValue(mockBudgetRecord);

      const unauthorizedActor: SponsorshipActor = {
        subjectId: 'attacker-1',
        role: 'owner',
        correlationId: 'corr-unauth',
      };

      await expect(
        service.getBudget('budget-1', unauthorizedActor),
      ).rejects.toMatchObject({
        response: {
          code: FeeSponsorshipErrorCode.NOT_AUTHORIZED,
        },
      });
    });
  });

  describe('updateBudget', () => {
    it('should update a budget successfully', async () => {
      (mockPrisma.feeSponsorshipBudget!.findUnique as jest.Mock).mockResolvedValue(mockBudgetRecord);
      (mockPrisma.feeSponsorshipBudget!.update as jest.Mock).mockResolvedValue({
        ...mockBudgetRecord,
        limitAmount: '2000000',
      });

      const dto: UpdateFeeSponsorshipBudgetDto = {
        limitAmount: '2000000',
      };

      const result = await service.updateBudget('budget-1', dto, mockActor);
      expect(result.limitAmount).toBe('2000000');
    });

    it('should throw NotFoundException for non-existent budget', async () => {
      (mockPrisma.feeSponsorshipBudget!.findUnique as jest.Mock).mockResolvedValue(null);

      await expect(
        service.updateBudget('nonexistent', {}, mockActor),
      ).rejects.toThrow(NotFoundException);
    });

    it('should reject update to a closed budget', async () => {
      const closedBudget = { ...mockBudgetRecord, status: FeeSponsorshipBudgetStatus.CLOSED };
      (mockPrisma.feeSponsorshipBudget!.findUnique as jest.Mock).mockResolvedValue(closedBudget);

      await expect(
        service.updateBudget('budget-1', {}, mockActor),
      ).rejects.toThrow(ConflictException);
    });

    it('should reject remainingAmount exceeding limit', async () => {
      (mockPrisma.feeSponsorshipBudget!.findUnique as jest.Mock).mockResolvedValue(mockBudgetRecord);

      const dto: UpdateFeeSponsorshipBudgetDto = {
        remainingAmount: '9999999',
      };

      await expect(
        service.updateBudget('budget-1', dto, mockActor),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('validateUpdateDto', () => {
    type ValidateUpdateDto = (dto: UpdateFeeSponsorshipBudgetDto) => void;

    const validateUpdateDto = (dto: UpdateFeeSponsorshipBudgetDto): void =>
      (
        service as unknown as {
          validateUpdateDto: ValidateUpdateDto;
        }
      ).validateUpdateDto(dto);

    it('keeps the private (dto) => void signature', () => {
      const descriptor = Object.getOwnPropertyDescriptor(
        FeeSponsorshipService.prototype,
        'validateUpdateDto',
      );

      expect(descriptor).toBeDefined();
      expect(typeof descriptor?.value).toBe('function');
      expect(descriptor?.value.length).toBe(1);
    });

    it('accepts an empty update DTO and returns undefined', () => {
      expect(validateUpdateDto({})).toBeUndefined();
    });

    it('accepts valid amount fields and returns undefined', () => {
      expect(
        validateUpdateDto({ limitAmount: '2000000', remainingAmount: '1000000' }),
      ).toBeUndefined();
    });

    it('rejects a non-positive limitAmount with INVALID_INPUT', () => {
      let thrown: unknown;
      try {
        validateUpdateDto({ limitAmount: '0' });
      } catch (error) {
        thrown = error;
      }

      expect(thrown).toBeInstanceOf(BadRequestException);
      expect((thrown as BadRequestException).getResponse()).toEqual({
        code: FeeSponsorshipErrorCode.INVALID_INPUT,
        message: 'limitAmount must be a positive integer string in stroops',
      });
    });

    it('rejects a non-positive remainingAmount with INVALID_INPUT', () => {
      let thrown: unknown;
      try {
        validateUpdateDto({ remainingAmount: '-5' });
      } catch (error) {
        thrown = error;
      }

      expect(thrown).toBeInstanceOf(BadRequestException);
      expect((thrown as BadRequestException).getResponse()).toEqual({
        code: FeeSponsorshipErrorCode.INVALID_INPUT,
        message: 'remainingAmount must be a positive integer string in stroops',
      });
    });

    it('is invoked by updateBudget with the update DTO', async () => {
      (mockPrisma.feeSponsorshipBudget!.findUnique as jest.Mock).mockResolvedValue(mockBudgetRecord);
      const spy = jest.spyOn(
        service as unknown as { validateUpdateDto: ValidateUpdateDto },
        'validateUpdateDto',
      );

      const dto: UpdateFeeSponsorshipBudgetDto = { limitAmount: '0' };
      await expect(
        service.updateBudget('budget-1', dto, mockActor),
      ).rejects.toThrow(BadRequestException);

      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy).toHaveBeenCalledWith(dto);
    });

    it('rejects an unauthorized actor before validating the DTO', async () => {
      (mockPrisma.feeSponsorshipBudget!.findUnique as jest.Mock).mockResolvedValue(mockBudgetRecord);
      const spy = jest.spyOn(
        service as unknown as { validateUpdateDto: ValidateUpdateDto },
        'validateUpdateDto',
      );

      const unauthorizedActor = {
        subjectId: 'attacker',
        role: 'owner' as const,
        correlationId: 'corr-unauthorized',
      };

      await expect(
        service.updateBudget('budget-1', { limitAmount: '0' }, unauthorizedActor),
      ).rejects.toThrow(ForbiddenException);

      expect(spy).not.toHaveBeenCalled();
    });
  });

  describe('closeBudget', () => {
    it('should close an active budget', async () => {
      (mockPrisma.feeSponsorshipBudget!.findUnique as jest.Mock).mockResolvedValue(mockBudgetRecord);
      (mockPrisma.feeSponsorshipBudget!.update as jest.Mock).mockResolvedValue({
        ...mockBudgetRecord,
        status: FeeSponsorshipBudgetStatus.CLOSED,
        remainingAmount: '0',
      });

      const result = await service.closeBudget('budget-1', mockActor);
      expect(result.status).toBe(FeeSponsorshipBudgetStatus.CLOSED);
      expect(result.remainingAmount).toBe('0');
    });

    it('should be idempotent for already-closed budgets', async () => {
      const closedBudget = { ...mockBudgetRecord, status: FeeSponsorshipBudgetStatus.CLOSED };
      (mockPrisma.feeSponsorshipBudget!.findUnique as jest.Mock).mockResolvedValue(closedBudget);

      const result = await service.closeBudget('budget-1', mockActor);
      expect(result.status).toBe(FeeSponsorshipBudgetStatus.CLOSED);
    });

    it('should throw NotFoundException for non-existent budget', async () => {
      (mockPrisma.feeSponsorshipBudget!.findUnique as jest.Mock).mockResolvedValue(null);

      await expect(service.closeBudget('nonexistent', mockActor)).rejects.toThrow(NotFoundException);
    });
  });

  describe('listBudgets', () => {
    it('should return budgets for a wallet', async () => {
      (mockPrisma.feeSponsorshipBudget!.findMany as jest.Mock).mockResolvedValue([mockBudgetRecord]);

      const result = await service.listBudgets('wallet-1', mockActor);
      expect(result).toHaveLength(1);
      expect(result[0].walletId).toBe('wallet-1');
    });

    it('should filter by network', async () => {
      (mockPrisma.feeSponsorshipBudget!.findMany as jest.Mock).mockResolvedValue([mockBudgetRecord]);

      const result = await service.listBudgets('wallet-1', mockActor, FeeSponsorshipNetwork.TESTNET);
      expect(result).toHaveLength(1);
    });
  });

  describe('parseAmount', () => {
    type ParseAmount = (value: string, correlationId: string) => bigint;

    const parseAmount = (value: string, correlationId: string): bigint =>
      (service as unknown as { parseAmount: ParseAmount }).parseAmount(
        value,
        correlationId,
      );

    it('keeps the (value: string, correlationId: string) call shape', () => {
      expect(service).toHaveProperty('parseAmount');
      expect(typeof (service as unknown as { parseAmount: unknown }).parseAmount).toBe(
        'function',
      );
      expect(parseAmount.length).toBe(2);
      expect(parseAmount('1000000', 'corr-123')).toBe(BigInt('1000000'));
    });

    it('returns the parsed bigint for a non-negative integer string', () => {
      expect(parseAmount('0', 'corr-123')).toBe(BigInt(0));
      expect(parseAmount('123456789', 'corr-123')).toBe(BigInt('123456789'));
    });

    it('rejects empty input with INVALID_INPUT and the correlationId', () => {
      let error: unknown;
      try {
        parseAmount('', 'corr-empty');
      } catch (e) {
        error = e;
      }

      expect(error).toBeInstanceOf(BadRequestException);
      expect((error as BadRequestException).getResponse()).toEqual({
        code: FeeSponsorshipErrorCode.INVALID_INPUT,
        message: 'Amounts must be non-negative integer strings',
        correlationId: 'corr-empty',
      });
    });

    it('rejects unauthorized/non-numeric input with INVALID_INPUT and the correlationId', () => {
      for (const value of ['-100', 'abc', '1.5', ' 10', '10 ', '0x10']) {
        let error: unknown;
        try {
          parseAmount(value, 'corr-unauthorized');
        } catch (e) {
          error = e;
        }

        expect(error).toBeInstanceOf(BadRequestException);
        expect((error as BadRequestException).getResponse()).toEqual({
          code: FeeSponsorshipErrorCode.INVALID_INPUT,
          message: 'Amounts must be non-negative integer strings',
          correlationId: 'corr-unauthorized',
        });
      }
    });
  });

  describe('fail-closed on dependency outage', () => {
    it('should return 503 when DB is unavailable for listBudgets', async () => {
      (mockPrisma.feeSponsorshipBudget!.findMany as jest.Mock).mockRejectedValue(
        new Prisma.PrismaClientInitializationError('connection refused', 'query'),
      );

      await expect(service.listBudgets('wallet-1', mockActor)).rejects.toThrow(ServiceUnavailableException);
    });
  });
});

describe('FeeSponsorshipController.updateBudget', () => {
  let controller: FeeSponsorshipController;
  let mockService: { updateBudget: jest.Mock };

  const budgetRecord = {
    id: 'budget-1',
    walletId: 'wallet-1',
    sponsorId: 'sponsor-1',
    limitAmount: '1000000',
    remainingAmount: '1000000',
    assetCode: null,
    assetIssuer: null,
    network: FeeSponsorshipNetwork.TESTNET,
    status: FeeSponsorshipBudgetStatus.ACTIVE,
    note: null,
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
    deletedAt: null,
  };

  beforeEach(() => {
    mockService = { updateBudget: jest.fn().mockResolvedValue(budgetRecord) };
    controller = new FeeSponsorshipController(mockService as any);
  });

  it('keeps the (id, body, req) signature and forwards the actor derived from req', async () => {
    expect(FeeSponsorshipController.prototype.updateBudget.length).toBe(3);

    const body: UpdateFeeSponsorshipBudgetDto = {
      limitAmount: '2000000',
      idempotencyKey: 'corr-1',
    };
    const req = { apiKeyContext: { developerId: 'dev-1' } } as any;

    const result = await controller.updateBudget('budget-1', body, req);

    expect(mockService.updateBudget).toHaveBeenCalledTimes(1);
    expect(mockService.updateBudget).toHaveBeenCalledWith('budget-1', body, {
      subjectId: 'dev-1',
      role: 'owner',
      correlationId: 'corr-1',
    });
    expect(result.id).toBe('budget-1');
  });

  it('rejects an unauthorized request with no authenticated developer', async () => {
    const body: UpdateFeeSponsorshipBudgetDto = { note: 'updated' };

    await expect(
      controller.updateBudget('budget-1', body, {} as any),
    ).rejects.toThrow(UnauthorizedException);
    expect(mockService.updateBudget).not.toHaveBeenCalled();
  });

  it('rejects an empty developer id on the request', async () => {
    const body: UpdateFeeSponsorshipBudgetDto = {};

    await expect(
      controller.updateBudget('budget-1', body, {
        apiKeyContext: { developerId: '' },
      } as any),
    ).rejects.toThrow(UnauthorizedException);
    expect(mockService.updateBudget).not.toHaveBeenCalled();
  });
});

describe('FeeSponsorshipController.listBudgets', () => {
  let controller: FeeSponsorshipController;
  let mockService: { listBudgets: jest.Mock };

  beforeEach(() => {
    mockService = {
      listBudgets: jest.fn().mockResolvedValue({ items: [], nextCursor: null }),
    };
    controller = new FeeSponsorshipController(mockService as any);
  });

  it('keeps the (query) signature and returns an empty page for empty input', async () => {
    expect(FeeSponsorshipController.prototype.listBudgets.length).toBe(1);

    const query = {
      walletId: 'wallet-1',
      network: FeeSponsorshipNetwork.TESTNET,
      limit: 20,
      cursor: undefined,
    } as any;

    const result = await controller.listBudgets(query);

    expect(mockService.listBudgets).toHaveBeenCalledTimes(1);
    expect(mockService.listBudgets).toHaveBeenCalledWith(
      'wallet-1',
      expect.objectContaining({ subjectId: 'dev-1', role: 'owner' }),
      FeeSponsorshipNetwork.TESTNET,
      { limit: 20, cursor: undefined },
    );
    expect(result).toEqual({ items: [], nextCursor: null });
  });

  it('rejects an unauthorized request with no authenticated developer', async () => {
    await expect(
      controller.listBudgets({ walletId: 'wallet-1' } as any),
    ).rejects.toThrow(UnauthorizedException);
    expect(mockService.listBudgets).not.toHaveBeenCalled();
  });
});
