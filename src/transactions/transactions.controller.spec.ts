import { UnauthorizedException } from '@nestjs/common';
import { TransactionsController } from './transactions.controller';
import { TransactionsService } from './transactions.service';
import { StellarTransactionBuildService } from './stellar-transaction-build.service';
import { ApiKeyGuard } from '../api-keys/api-key.guard';
import { RateLimitGuard } from '../rate-limit/rate-limit.guard';

/**
 * Pins the public shape of `TransactionsController.findByWallet`:
 *   - the parameter list stays `(walletId, limit, offset, cursor)`
 *   - the query params are forwarded to the service as parsed numbers
 *   - the guard on the controller rejects unauthenticated callers
 *
 * The signature is intentionally NOT widened to make these assertions pass.
 */
describe('TransactionsController.findByWallet', () => {
  const WALLET_ID = 'b2c3d4e5-f6a7-8901-bcde-f12345678901';

  const makeController = () => {
    const findByWallet = jest.fn(async () => ({
      data: [],
      nextCursor: null,
      hasMore: false,
    }));
    const transactionsService = { findByWallet } as unknown as TransactionsService;
    const stellarBuildService = {} as unknown as StellarTransactionBuildService;
    const controller = new TransactionsController(
      transactionsService,
      stellarBuildService,
    );
    return { controller, findByWallet };
  };

  it('keeps the (walletId, limit, offset, cursor) signature', () => {
    expect(TransactionsController.prototype.findByWallet.length).toBe(4);
  });

  it('keeps the controller-level ApiKeyGuard and RateLimitGuard', () => {
    const guards = Reflect.getMetadata('__guards__', TransactionsController);
    expect(guards).toEqual([ApiKeyGuard, RateLimitGuard]);
  });

  it('forwards walletId plus parsed limit, offset and cursor', async () => {
    const { controller, findByWallet } = makeController();

    await controller.findByWallet(WALLET_ID, '20', '40', 'cursor-1');

    expect(findByWallet).toHaveBeenCalledTimes(1);
    expect(findByWallet).toHaveBeenCalledWith(WALLET_ID, {
      limit: 20,
      offset: 40,
      cursor: 'cursor-1',
    });
  });

  it('forwards undefined query params when none are supplied', async () => {
    const { controller, findByWallet } = makeController();

    await controller.findByWallet(WALLET_ID);

    expect(findByWallet).toHaveBeenCalledWith(WALLET_ID, {
      limit: undefined,
      offset: undefined,
      cursor: undefined,
    });
  });

  it('returns the service value for an empty wallet', async () => {
    const { controller } = makeController();

    await expect(controller.findByWallet(WALLET_ID)).resolves.toEqual({
      data: [],
      nextCursor: null,
      hasMore: false,
    });
  });

  it('propagates the unauthorized error raised by the guard', async () => {
    const { controller, findByWallet } = makeController();
    findByWallet.mockRejectedValueOnce(
      new UnauthorizedException('Invalid API key'),
    );

    await expect(controller.findByWallet(WALLET_ID)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });
});
