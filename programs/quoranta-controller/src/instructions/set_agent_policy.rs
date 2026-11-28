use anchor_lang::prelude::*;

use crate::{
    constants::{AGENT_SEED, TREASURY_SEED},
    error::QuorantaError,
    state::{AgentPolicy, Treasury},
};

#[derive(Accounts)]
pub struct SetAgentPolicy<'info> {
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

    /// CHECK: This key selects the agent policy PDA and is checked against the stored policy; no account data is read.
    pub agent: UncheckedAccount<'info>,

    #[account(
        mut,
        seeds = [
            AGENT_SEED,
            treasury.key().as_ref(),
            agent.key().as_ref()
        ],
        bump = agent_policy.bump,
        has_one = treasury,
        has_one = agent
    )]
    pub agent_policy: Account<'info, AgentPolicy>,
}

pub fn handle_set_agent_policy(
    ctx: Context<SetAgentPolicy>,
    active: bool,
    max_channel_deposit: u64,
    expires_at: i64,
) -> Result<()> {
    require!(max_channel_deposit > 0, QuorantaError::InvalidDeposit);

    if active {
        require!(
            expires_at > Clock::get()?.unix_timestamp,
            QuorantaError::InvalidPolicyExpiry
        );
    }

    let policy = &mut ctx.accounts.agent_policy;
    policy.active = active;
    policy.max_channel_deposit = max_channel_deposit;
    policy.expires_at = expires_at;

    msg!(
        "Agent policy updated: {} active={}",
        policy.agent,
        policy.active
    );

    Ok(())
}
