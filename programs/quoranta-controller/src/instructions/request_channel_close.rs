use anchor_lang::{
    prelude::*,
    solana_program::{
        instruction::{AccountMeta, Instruction},
        program::invoke_signed,
    },
};

use crate::{
    constants::{PAYMENT_CHANNELS_PROGRAM_ID, TREASURY_SEED},
    error::QuorantaError,
    state::Treasury,
};

#[derive(Accounts)]
pub struct RequestChannelClose<'info> {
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

    /// CHECK: Owner, version, status, payer, mint and PDA are verified below.
    #[account(mut)]
    pub channel: UncheckedAccount<'info>,

    /// CHECK: Exact executable Payment Channels program is checked below.
    pub payment_channels_program: UncheckedAccount<'info>,
}

fn read_channel_key(data: &[u8], offset: usize) -> Result<Pubkey> {
    let source = data
        .get(offset..offset + 32)
        .ok_or_else(|| error!(QuorantaError::InvalidPaymentChannelAccount))?;

    let mut bytes = [0u8; 32];
    bytes.copy_from_slice(source);
    Ok(Pubkey::new_from_array(bytes))
}

fn read_channel_u64(data: &[u8], offset: usize) -> Result<u64> {
    let source = data
        .get(offset..offset + 8)
        .ok_or_else(|| error!(QuorantaError::InvalidPaymentChannelAccount))?;

    let mut bytes = [0u8; 8];
    bytes.copy_from_slice(source);
    Ok(u64::from_le_bytes(bytes))
}

/// The treasury owner may initiate the upstream payer close path.
///
/// The controller validates the complete channel identity before signing
/// requestClose as the treasury PDA. It cannot close a channel belonging
/// to another payer, another mint, or another Payment Channels program.
pub fn handle_request_channel_close(ctx: Context<RequestChannelClose>) -> Result<()> {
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

    let channel_info = ctx.accounts.channel.to_account_info();

    require_keys_eq!(
        *channel_info.owner,
        PAYMENT_CHANNELS_PROGRAM_ID,
        QuorantaError::InvalidPaymentChannelAccount
    );

    let data = channel_info.try_borrow_data()?;

    // Payment Channels V1 has a fixed 256-byte channel account.
    require!(
        data.len() == 256 && data[0] == 1 && data[1] == 1,
        QuorantaError::InvalidPaymentChannelAccount
    );

    // requestClose is only valid from OPEN (status discriminator 0).
    require!(data[3] == 0, QuorantaError::InvalidChannelStatus);

    let treasury_key = ctx.accounts.treasury.key();
    let channel_payer = read_channel_key(&data, 88)?;
    let channel_payee = read_channel_key(&data, 120)?;
    let authorized_signer = read_channel_key(&data, 152)?;
    let channel_mint = read_channel_key(&data, 184)?;

    require_keys_eq!(
        channel_payer,
        treasury_key,
        QuorantaError::InvalidChannelPayer
    );

    require_keys_eq!(
        channel_mint,
        ctx.accounts.treasury.mint,
        QuorantaError::InvalidChannelMint
    );

    // Re-derive the exact upstream PDA from its stored immutable seeds.
    let salt = read_channel_u64(&data, 4)?;
    let open_slot = read_channel_u64(&data, 248)?;
    let salt_bytes = salt.to_le_bytes();
    let open_slot_bytes = open_slot.to_le_bytes();

    let (expected_channel, expected_bump) = Pubkey::find_program_address(
        &[
            b"channel",
            treasury_key.as_ref(),
            channel_payee.as_ref(),
            channel_mint.as_ref(),
            authorized_signer.as_ref(),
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

    require!(
        data[2] == expected_bump,
        QuorantaError::InvalidChannelAddress
    );

    // Release the account-data borrow before making the CPI.
    drop(data);

    let instruction = Instruction {
        program_id: PAYMENT_CHANNELS_PROGRAM_ID,
        accounts: vec![
            AccountMeta::new_readonly(treasury_key, true),
            AccountMeta::new(ctx.accounts.channel.key(), false),
        ],
        data: vec![5], // Payment Channels requestClose discriminator.
    };

    let treasury_id = ctx.accounts.treasury.treasury_id;
    let treasury_bump = [ctx.accounts.treasury.bump];

    let signer_seeds: &[&[u8]] = &[
        TREASURY_SEED,
        ctx.accounts.treasury.owner.as_ref(),
        &treasury_id,
        &treasury_bump,
    ];

    let account_infos = [
        ctx.accounts.treasury.to_account_info(),
        ctx.accounts.channel.to_account_info(),
        ctx.accounts.payment_channels_program.to_account_info(),
    ];

    invoke_signed(&instruction, &account_infos, &[signer_seeds])?;

    msg!(
        "Treasury owner initiated Payment Channels close: {}",
        expected_channel
    );

    Ok(())
}
