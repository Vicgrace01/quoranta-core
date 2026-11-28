use anchor_lang::prelude::*;
use anchor_lang::solana_program::{
    instruction::{AccountMeta, Instruction},
    program::invoke_signed,
    pubkey::Pubkey,
};

use crate::{
    constants::{
        is_supported_token_program, AGENT_SEED, ASSOCIATED_TOKEN_PROGRAM_ID, OPEN_SLOT_WINDOW,
        PAYMENT_CHANNELS_OPEN_DISCRIMINATOR, PAYMENT_CHANNELS_PROGRAM_ID, REQUEST_SEED,
        TREASURY_SEED, VENDOR_SEED,
    },
    error::QuorantaError,
    state::{AgentPolicy, RequestReceipt, Treasury, VendorPolicy},
};

#[derive(Accounts)]
#[instruction(
    request_id: [u8; 32],
    deposit: u64,
    grace_period: u32,
    salt: u64,
    open_slot: u64
)]
pub struct OpenAgentChannel<'info> {
    pub agent: Signer<'info>,

    #[account(
        mut,
        seeds = [
            TREASURY_SEED,
            treasury.owner.as_ref(),
            treasury.treasury_id.as_ref()
        ],
        bump = treasury.bump
    )]
    pub treasury: Account<'info, Treasury>,

    #[account(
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

    /// CHECK: The vendor address is bound to the allowlist PDA and upstream channel.
    pub vendor: UncheckedAccount<'info>,

    #[account(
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

    #[account(mut)]
    pub rent_payer: Signer<'info>,

    #[account(
        init,
        payer = rent_payer,
        space = 8 + RequestReceipt::INIT_SPACE,
        seeds = [
            REQUEST_SEED,
            treasury.key().as_ref(),
            agent.key().as_ref(),
            request_id.as_ref()
        ],
        bump
    )]
    pub request_receipt: Account<'info, RequestReceipt>,

    /// CHECK: Its owner, mint and token program are validated here and by Payment Channels.
    pub mint: UncheckedAccount<'info>,

    /// CHECK: Canonical ATA is derived and Payment Channels validates token account data.
    #[account(mut)]
    pub treasury_token_account: UncheckedAccount<'info>,

    /// CHECK: The Payment Channels program validates the channel PDA.
    #[account(mut)]
    pub channel: UncheckedAccount<'info>,

    /// CHECK: Canonical escrow ATA is derived and created idempotently upstream.
    #[account(mut)]
    pub channel_token_account: UncheckedAccount<'info>,

    /// CHECK: Restricted to SPL Token or Token-2022 and validated upstream.
    pub token_program: UncheckedAccount<'info>,

    pub system_program: Program<'info, System>,
    pub rent: Sysvar<'info, Rent>,

    /// CHECK: Exact associated token program ID is checked below.
    pub associated_token_program: UncheckedAccount<'info>,

    /// CHECK: Must be the Payment Channels event-authority PDA.
    pub event_authority: UncheckedAccount<'info>,

    /// CHECK: Must be the pinned Payment Channels executable program.
    pub payment_channels_program: UncheckedAccount<'info>,
}

pub fn encode_open_instruction_data(
    salt: u64,
    deposit: u64,
    grace_period: u32,
    open_slot: u64,
) -> Vec<u8> {
    let mut data = Vec::with_capacity(33);

    data.push(PAYMENT_CHANNELS_OPEN_DISCRIMINATOR);
    data.extend_from_slice(&salt.to_le_bytes());
    data.extend_from_slice(&deposit.to_le_bytes());
    data.extend_from_slice(&grace_period.to_le_bytes());
    data.extend_from_slice(&open_slot.to_le_bytes());
    data.extend_from_slice(&0u32.to_le_bytes());

    data
}

pub fn handle_open_channel(
    ctx: Context<OpenAgentChannel>,
    request_id: [u8; 32],
    deposit: u64,
    grace_period: u32,
    salt: u64,
    open_slot: u64,
) -> Result<()> {
    require!(!ctx.accounts.treasury.paused, QuorantaError::TreasuryPaused);

    require!(
        ctx.accounts.agent_policy.active,
        QuorantaError::AgentInactive
    );

    require!(
        Clock::get()?.unix_timestamp < ctx.accounts.agent_policy.expires_at,
        QuorantaError::AgentExpired
    );

    require!(
        ctx.accounts.vendor_policy.active,
        QuorantaError::VendorNotAllowed
    );

    require!(deposit > 0, QuorantaError::InvalidDeposit);

    require!(
        deposit <= ctx.accounts.agent_policy.max_channel_deposit,
        QuorantaError::AgentDepositCapExceeded
    );

    require!(grace_period > 0, QuorantaError::InvalidGracePeriod);

    require!(request_id != [0u8; 32], QuorantaError::InvalidRequestId);

    let token_program_id = ctx.accounts.token_program.key();

    require!(
        is_supported_token_program(&token_program_id),
        QuorantaError::InvalidTokenProgram
    );

    require_keys_eq!(
        token_program_id,
        ctx.accounts.treasury.token_program,
        QuorantaError::InvalidTokenProgram
    );

    require!(
        ctx.accounts.token_program.to_account_info().executable,
        QuorantaError::TokenProgramNotExecutable
    );

    require_keys_eq!(
        *ctx.accounts.mint.to_account_info().owner,
        token_program_id,
        QuorantaError::MintOwnerMismatch
    );

    require_keys_eq!(
        ctx.accounts.mint.key(),
        ctx.accounts.treasury.mint,
        QuorantaError::InvalidMint
    );

    require_keys_eq!(
        ctx.accounts.associated_token_program.key(),
        ASSOCIATED_TOKEN_PROGRAM_ID,
        QuorantaError::InvalidAssociatedTokenProgram
    );

    require!(
        ctx.accounts
            .associated_token_program
            .to_account_info()
            .executable,
        QuorantaError::AssociatedTokenProgramNotExecutable
    );

    require_keys_eq!(
        ctx.accounts.payment_channels_program.key(),
        PAYMENT_CHANNELS_PROGRAM_ID,
        QuorantaError::InvalidPaymentChannelsProgram
    );

    require!(
        ctx.accounts
            .payment_channels_program
            .to_account_info()
            .executable,
        QuorantaError::PaymentChannelsProgramNotExecutable
    );

    // Check the upstream program's event-authority PDA.
    let (expected_event_authority, _) =
        Pubkey::find_program_address(&[b"event_authority"], &PAYMENT_CHANNELS_PROGRAM_ID);

    require_keys_eq!(
        ctx.accounts.event_authority.key(),
        expected_event_authority,
        QuorantaError::InvalidEventAuthority
    );

    // The upstream program requires open_slot to be current or recent.
    let clock = Clock::get()?;

    require!(
        open_slot <= clock.slot && clock.slot.saturating_sub(open_slot) <= OPEN_SLOT_WINDOW,
        QuorantaError::InvalidOpenSlot
    );

    let treasury_key = ctx.accounts.treasury.key();
    let vendor_key = ctx.accounts.vendor.key();
    let mint_key = ctx.accounts.mint.key();
    let agent_key = ctx.accounts.agent.key();

    // Match the upstream Payment Channels channel PDA derivation exactly.
    let salt_bytes = salt.to_le_bytes();
    let open_slot_bytes = open_slot.to_le_bytes();

    let (expected_channel, _) = Pubkey::find_program_address(
        &[
            b"channel",
            treasury_key.as_ref(),
            vendor_key.as_ref(),
            mint_key.as_ref(),
            agent_key.as_ref(),
            &salt_bytes,
            &open_slot_bytes,
        ],
        &PAYMENT_CHANNELS_PROGRAM_ID,
    );

    require_keys_eq!(
        ctx.accounts.channel.key(),
        expected_channel,
        QuorantaError::InvalidChannelAddress
    );

    // Verify the canonical treasury ATA.
    let (expected_treasury_ata, _) = Pubkey::find_program_address(
        &[
            treasury_key.as_ref(),
            token_program_id.as_ref(),
            mint_key.as_ref(),
        ],
        &ASSOCIATED_TOKEN_PROGRAM_ID,
    );

    require_keys_eq!(
        ctx.accounts.treasury_token_account.key(),
        expected_treasury_ata,
        QuorantaError::InvalidTreasuryTokenAddress
    );

    // Verify the canonical channel escrow ATA.
    let (expected_channel_ata, _) = Pubkey::find_program_address(
        &[
            expected_channel.as_ref(),
            token_program_id.as_ref(),
            mint_key.as_ref(),
        ],
        &ASSOCIATED_TOKEN_PROGRAM_ID,
    );

    require_keys_eq!(
        ctx.accounts.channel_token_account.key(),
        expected_channel_ata,
        QuorantaError::InvalidChannelTokenAddress
    );

    // Build the exact 14-account upstream open instruction.
    // The authorized_signer is the agent; the payee is the vendor.
    let instruction = Instruction {
        program_id: PAYMENT_CHANNELS_PROGRAM_ID,
        accounts: vec![
            AccountMeta::new(treasury_key, true),
            AccountMeta::new(ctx.accounts.rent_payer.key(), true),
            AccountMeta::new_readonly(vendor_key, false),
            AccountMeta::new_readonly(mint_key, false),
            AccountMeta::new_readonly(agent_key, false),
            AccountMeta::new(ctx.accounts.channel.key(), false),
            AccountMeta::new(ctx.accounts.treasury_token_account.key(), false),
            AccountMeta::new(ctx.accounts.channel_token_account.key(), false),
            AccountMeta::new_readonly(token_program_id, false),
            AccountMeta::new_readonly(ctx.accounts.system_program.key(), false),
            AccountMeta::new_readonly(ctx.accounts.rent.key(), false),
            AccountMeta::new_readonly(ctx.accounts.associated_token_program.key(), false),
            AccountMeta::new_readonly(ctx.accounts.event_authority.key(), false),
            AccountMeta::new_readonly(ctx.accounts.payment_channels_program.key(), false),
        ],
        data: encode_open_instruction_data(salt, deposit, grace_period, open_slot),
    };

    // The CPI must receive account infos in the exact same order.
    let account_infos = [
        ctx.accounts.treasury.to_account_info(),
        ctx.accounts.rent_payer.to_account_info(),
        ctx.accounts.vendor.to_account_info(),
        ctx.accounts.mint.to_account_info(),
        ctx.accounts.agent.to_account_info(),
        ctx.accounts.channel.to_account_info(),
        ctx.accounts.treasury_token_account.to_account_info(),
        ctx.accounts.channel_token_account.to_account_info(),
        ctx.accounts.token_program.to_account_info(),
        ctx.accounts.system_program.to_account_info(),
        ctx.accounts.rent.to_account_info(),
        ctx.accounts.associated_token_program.to_account_info(),
        ctx.accounts.event_authority.to_account_info(),
        ctx.accounts.payment_channels_program.to_account_info(),
    ];

    // Sign only as the Quoranta Treasury PDA.
    let treasury_bump = [ctx.accounts.treasury.bump];
    let treasury_id = ctx.accounts.treasury.treasury_id;

    let treasury_signer_seeds: &[&[u8]] = &[
        TREASURY_SEED,
        ctx.accounts.treasury.owner.as_ref(),
        &treasury_id,
        &treasury_bump,
    ];

    invoke_signed(&instruction, &account_infos, &[treasury_signer_seeds])?;

    // The receipt is committed only if the CPI succeeds.
    // Solana transaction atomicity rolls it back if any CPI step fails.
    let receipt = &mut ctx.accounts.request_receipt;

    receipt.treasury = treasury_key;
    receipt.agent = agent_key;
    receipt.request_id = request_id;
    receipt.channel = expected_channel;
    receipt.deposit = deposit;
    receipt.open_slot = open_slot;
    receipt.bump = ctx.bumps.request_receipt;

    msg!(
        "Payment Channel opened: channel={} deposit={} slot={}",
        expected_channel,
        deposit,
        open_slot
    );

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn open_instruction_wire_format_is_exact() {
        let salt = 0x0807_0605_0403_0201u64;
        let deposit = 70_000_000u64;
        let grace_period = 3_600u32;
        let open_slot = 42u64;

        let data = encode_open_instruction_data(salt, deposit, grace_period, open_slot);

        assert_eq!(data.len(), 33);
        assert_eq!(data[0], 1);
        assert_eq!(&data[1..9], &salt.to_le_bytes());
        assert_eq!(&data[9..17], &deposit.to_le_bytes());
        assert_eq!(&data[17..21], &grace_period.to_le_bytes());
        assert_eq!(&data[21..29], &open_slot.to_le_bytes());
        assert_eq!(&data[29..33], &0u32.to_le_bytes());
    }
}
