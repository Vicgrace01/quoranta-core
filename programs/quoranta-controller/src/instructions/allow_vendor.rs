use anchor_lang::prelude::*;

use crate::{
    constants::{TREASURY_SEED, VENDOR_SEED},
    error::QuorantaError,
    state::{Treasury, VendorPolicy},
};

#[derive(Accounts)]
pub struct AllowVendor<'info> {
    #[account(mut)]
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

    /// CHECK: The vendor is used only as an identity key; the handler rejects the default key and the treasury key. No account data is read.
    pub vendor: UncheckedAccount<'info>,

    #[account(
        init,
        payer = owner,
        space = 8 + VendorPolicy::INIT_SPACE,
        seeds = [
            VENDOR_SEED,
            treasury.key().as_ref(),
            vendor.key().as_ref()
        ],
        bump
    )]
    pub vendor_policy: Account<'info, VendorPolicy>,

    pub system_program: Program<'info, System>,
}

pub fn handle_allow_vendor(ctx: Context<AllowVendor>) -> Result<()> {
    require!(
        ctx.accounts.vendor.key() != Pubkey::default(),
        QuorantaError::InvalidVendor
    );

    require_keys_neq!(
        ctx.accounts.vendor.key(),
        ctx.accounts.treasury.key(),
        QuorantaError::InvalidVendor
    );

    let policy = &mut ctx.accounts.vendor_policy;
    policy.treasury = ctx.accounts.treasury.key();
    policy.vendor = ctx.accounts.vendor.key();
    policy.active = true;
    policy.bump = ctx.bumps.vendor_policy;

    msg!("Vendor allowlisted: {}", policy.vendor);

    Ok(())
}
