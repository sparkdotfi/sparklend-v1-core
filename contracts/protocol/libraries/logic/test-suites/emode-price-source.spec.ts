import { expect } from 'chai';
import { utils } from 'ethers';
import { MAX_UINT_AMOUNT } from '../helpers/constants';
import { makeSuite, TestEnv } from './helpers/make-suite';

makeSuite('EMode price source for uncategorised collateral', (testEnv: TestEnv) => {
  it('values uncategorised collateral with the active eMode price source and allows the borrow', async () => {
    const {
      pool,
      usdc,
      weth,
      configurator,
      poolAdmin,
      aaveOracle,
      users: [user0, , user2],
    } = testEnv;

    const usdcPrice = await aaveOracle.getAssetPrice(usdc.address);
    const wethPrice = await aaveOracle.getAssetPrice(weth.address);
    expect(wethPrice).to.be.gt(usdcPrice);

    // eMode category 3: uncategorised USDC must be valued at the category price source (WETH/USD here).
    await configurator.connect(poolAdmin.signer).setEModeCategory(3, 9000, 9300, 10500, weth.address, 'ETH');
    await configurator.connect(poolAdmin.signer).setAssetEModeCategory(weth.address, 3);

    // WETH liquidity for the borrow (the borrow is 50,000 WETH because 100,000 USDC is valued at the ETH price).
    await weth.connect(user2.signer)['mint(uint256)'](utils.parseUnits('100000', 18));
    await weth.connect(user2.signer).approve(pool.address, MAX_UINT_AMOUNT);
    await pool.connect(user2.signer).supply(weth.address, utils.parseUnits('100000', 18), user2.address, 0);

    const supplyAmount = utils.parseUnits('100000', 6); // 100,000 USDC, eModeCategory == 0
    await usdc.connect(user0.signer)['mint(uint256)'](supplyAmount);
    await usdc.connect(user0.signer).approve(pool.address, MAX_UINT_AMOUNT);
    await pool.connect(user0.signer).supply(usdc.address, supplyAmount, user0.address, 0);
    await pool.connect(user0.signer).setUserEMode(3);

    const data = await pool.getUserAccountData(user0.address);
    // 100,000 USDC (6 decimals) valued at the eMode price source (wethPrice, 8 decimals base currency).
    const expectedCollateral = supplyAmount.mul(wethPrice).div(utils.parseUnits('1', 6));
    expect(data.totalCollateralBase).to.be.eq(expectedCollateral);

    // Borrow 50% of the eMode-valued collateral in WETH: above the reserve-oracle capacity
    // (100,000 USDC * USDC LTV), so it only passes because uncategorised USDC uses the eMode price source.
    const borrowAmount = expectedCollateral.mul(5000).div(10000).mul(utils.parseUnits('1', 18)).div(wethPrice);
    await pool.connect(user0.signer).borrow(weth.address, borrowAmount, 2, 0, user0.address);

    expect(await weth.balanceOf(user0.address)).to.be.gte(borrowAmount);
    const after = await pool.getUserAccountData(user0.address);
    expect(after.totalDebtBase).to.be.gt(0);
    expect(after.healthFactor).to.be.gt(utils.parseUnits('1', 18));
  });
});
