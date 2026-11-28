use anchor_lang::prelude::*;

use crate::{
    constants::{TREASURY_SEED, VENDOR_SEED},
    state::{Treasury, VendorPolicy},
};

#[derive(Accounts)]
pub struct SetVendorStatus<'info> {
    pub owner: Signer<'info>,

    #[account(
        seeds = [
            TREASURY_SEED,
            owner.key().as_ref(),
            treasury.treasury_id.as_ref()
        ],
        bump = treasury.bump,
        has_one = owner
    )]
    pub treasury: Account<'info, Treasury>,

    /// CHECK: Its key is bound to the vendor policy PDA.
    pub vendor: UncheckedAccount<'info>,

    #[account(
        mut,
        seeds = [
            VENDOR_SEED,
            treasury.key().as_ref(),
            vendor.key().as_ref()
        ],
        bump = vendor_policy.bump,
        has_one = treasury,
        has_one = vendor
    )]
    pub vendor_policy: Account<'info, VendorPolicy>,
}

pub fn handle_set_vendor_status(ctx: Context<SetVendorStatus>, active: bool) -> Result<()> {
    ctx.accounts.vendor_policy.active = active;

    msg!(
        "Vendor status updated: {} active={}",
        ctx.accounts.vendor_policy.vendor,
        active
    );

    Ok(())
}
