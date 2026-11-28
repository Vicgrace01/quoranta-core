use anchor_lang::prelude::*;

use crate::{
    constants::{AGENT_SEED, TREASURY_SEED},
    error::QuorantaError,
    state::{AgentPolicy, Treasury},
};

#[derive(Accounts)]
pub struct RegisterAgent<'info> {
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

    /// CHECK: The agent key is checked as an on-curve public key and used only as the policy identity; no account data is read.
    pub agent: UncheckedAccount<'info>,

    #[account(
        init,
        payer = owner,
        space = 8 + AgentPolicy::INIT_SPACE,
        seeds = [
            AGENT_SEED,
            treasury.key().as_ref(),
            agent.key().as_ref()
        ],
        bump
    )]
    pub agent_policy: Account<'info, AgentPolicy>,

    pub system_program: Program<'info, System>,
}

pub fn handle_register_agent(
    ctx: Context<RegisterAgent>,
    max_channel_deposit: u64,
    expires_at: i64,
) -> Result<()> {
    require!(
        ctx.accounts.agent.key().is_on_curve(),
        QuorantaError::InvalidVendor
    );

    require!(max_channel_deposit > 0, QuorantaError::InvalidDeposit);

    require!(
        expires_at > Clock::get()?.unix_timestamp,
        QuorantaError::InvalidPolicyExpiry
    );

    let policy = &mut ctx.accounts.agent_policy;
    policy.treasury = ctx.accounts.treasury.key();
    policy.agent = ctx.accounts.agent.key();
    policy.max_channel_deposit = max_channel_deposit;
    policy.expires_at = expires_at;
    policy.active = true;
    policy.bump = ctx.bumps.agent_policy;

    msg!("Agent registered: {}", policy.agent);

    Ok(())
}
