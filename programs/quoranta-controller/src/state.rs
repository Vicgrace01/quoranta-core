use anchor_lang::prelude::*;

#[account]
#[derive(InitSpace)]
pub struct Treasury {
    pub owner: Pubkey,
    pub treasury_id: [u8; 32],
    pub mint: Pubkey,
    pub token_program: Pubkey,
    pub paused: bool,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct AgentPolicy {
    pub treasury: Pubkey,
    pub agent: Pubkey,
    pub max_channel_deposit: u64,
    pub expires_at: i64,
    pub active: bool,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct VendorPolicy {
    pub treasury: Pubkey,
    pub vendor: Pubkey,
    pub active: bool,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct RequestReceipt {
    pub treasury: Pubkey,
    pub agent: Pubkey,
    pub request_id: [u8; 32],
    pub channel: Pubkey,
    pub deposit: u64,
    pub open_slot: u64,
    pub bump: u8,
}
