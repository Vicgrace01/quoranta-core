use anchor_lang::prelude::*;

use crate::{constants::TREASURY_SEED, state::Treasury};

#[derive(Accounts)]
pub struct SetTreasuryPaused<'info> {
    pub owner: Signer<'info>,

    #[account(
        mut,
        seeds = [
            TREASURY_SEED,
            owner.key().as_ref(),
            treasury.treasury_id.as_ref()
        ],
        bump = treasury.bump,
        has_one = owner
    )]
    pub treasury: Account<'info, Treasury>,
}

pub fn handle_set_treasury_paused(ctx: Context<SetTreasuryPaused>, paused: bool) -> Result<()> {
    ctx.accounts.treasury.paused = paused;

    msg!("Treasury pause state: {}", paused);

    Ok(())
}
