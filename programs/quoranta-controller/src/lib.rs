pub mod constants;
pub mod error;
pub mod instructions;
pub mod state;

// Anchor's #[program] macro expects generated __client_accounts_*
// modules and their account contexts to be reachable from the crate root.
pub use instructions::allow_vendor::*;
pub use instructions::initialize_treasury::*;
pub use instructions::open_channel::*;
pub use instructions::request_channel_close::*;
pub use instructions::register_agent::*;
pub use instructions::set_agent_policy::*;
pub use instructions::set_treasury_paused::*;
pub use instructions::set_vendor_status::*;

pub use state::*;

use anchor_lang::prelude::*;

declare_id!("FDzTkSUmjAkAnwxXJZ6kTfkE2mrDHdHZjPao9Q7aargK");

#[program]
pub mod quoranta_controller {
    use super::*;

    pub fn initialize_treasury(
        ctx: Context<InitializeTreasury>,
        treasury_id: [u8; 32],
    ) -> Result<()> {
        instructions::initialize_treasury::handle_initialize_treasury(ctx, treasury_id)
    }

    pub fn register_agent(
        ctx: Context<RegisterAgent>,
        max_channel_deposit: u64,
        expires_at: i64,
    ) -> Result<()> {
        instructions::register_agent::handle_register_agent(ctx, max_channel_deposit, expires_at)
    }

    pub fn set_agent_policy(
        ctx: Context<SetAgentPolicy>,
        active: bool,
        max_channel_deposit: u64,
        expires_at: i64,
    ) -> Result<()> {
        instructions::set_agent_policy::handle_set_agent_policy(
            ctx,
            active,
            max_channel_deposit,
            expires_at,
        )
    }

    pub fn allow_vendor(ctx: Context<AllowVendor>) -> Result<()> {
        instructions::allow_vendor::handle_allow_vendor(ctx)
    }

    pub fn set_vendor_status(ctx: Context<SetVendorStatus>, active: bool) -> Result<()> {
        instructions::set_vendor_status::handle_set_vendor_status(ctx, active)
    }

    pub fn set_treasury_paused(ctx: Context<SetTreasuryPaused>, paused: bool) -> Result<()> {
        instructions::set_treasury_paused::handle_set_treasury_paused(ctx, paused)
    }

    pub fn request_channel_close(ctx: Context<RequestChannelClose>) -> Result<()> {
        instructions::request_channel_close::handle_request_channel_close(ctx)
    }

    pub fn open_agent_channel(
        ctx: Context<OpenAgentChannel>,
        request_id: [u8; 32],
        deposit: u64,
        grace_period: u32,
        salt: u64,
        open_slot: u64,
    ) -> Result<()> {
        instructions::open_channel::handle_open_channel(
            ctx,
            request_id,
            deposit,
            grace_period,
            salt,
            open_slot,
        )
    }
}
