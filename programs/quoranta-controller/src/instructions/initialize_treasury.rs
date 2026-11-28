use anchor_lang::prelude::*;

use crate::{
    constants::{is_supported_token_program, TREASURY_SEED},
    error::QuorantaError,
    state::Treasury,
};

#[derive(Accounts)]
#[instruction(treasury_id: [u8; 32])]
pub struct InitializeTreasury<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,

    #[account(
        init,
        payer = owner,
        space = 8 + Treasury::INIT_SPACE,
        seeds = [
            TREASURY_SEED,
            owner.key().as_ref(),
            treasury_id.as_ref()
        ],
        bump
    )]
    pub treasury: Account<'info, Treasury>,

    /// CHECK: The handler verifies that the mint is owned by the selected supported token program.
    pub mint: UncheckedAccount<'info>,
    /// CHECK: The handler restricts this to supported executable SPL Token program IDs.
    pub token_program: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

pub fn handle_initialize_treasury(
    ctx: Context<InitializeTreasury>,
    treasury_id: [u8; 32],
) -> Result<()> {
    require!(treasury_id != [0u8; 32], QuorantaError::InvalidRequestId);

    let token_program = ctx.accounts.token_program.key();

    require!(
        is_supported_token_program(&token_program),
        QuorantaError::InvalidTokenProgram
    );

    require!(
        ctx.accounts.token_program.to_account_info().executable,
        QuorantaError::TokenProgramNotExecutable
    );

    require!(
        ctx.accounts.mint.to_account_info().data_len() > 0,
        QuorantaError::InvalidMint
    );

    require_keys_eq!(
        *ctx.accounts.mint.to_account_info().owner,
        token_program,
        QuorantaError::MintOwnerMismatch
    );

    let treasury = &mut ctx.accounts.treasury;

    treasury.owner = ctx.accounts.owner.key();
    treasury.treasury_id = treasury_id;
    treasury.mint = ctx.accounts.mint.key();
    treasury.token_program = token_program;
    treasury.paused = false;
    treasury.bump = ctx.bumps.treasury;

    msg!("Quoranta treasury initialized: {}", treasury.key());

    Ok(())
}
