use anchor_lang::prelude::*;

#[error_code]
pub enum QuorantaError {
    #[msg("The selected token program is not supported")]
    InvalidTokenProgram,

    #[msg("The mint account is not owned by the selected token program")]
    MintOwnerMismatch,

    #[msg("The mint account is invalid")]
    InvalidMint,

    #[msg("The treasury is paused")]
    TreasuryPaused,

    #[msg("The agent is inactive or revoked")]
    AgentInactive,

    #[msg("The agent policy has expired")]
    AgentExpired,

    #[msg("The requested deposit exceeds the agent's per-channel limit")]
    AgentDepositCapExceeded,

    #[msg("The vendor is not allowlisted")]
    VendorNotAllowed,

    #[msg("The deposit must be greater than zero")]
    InvalidDeposit,

    #[msg("The grace period must be greater than zero")]
    InvalidGracePeriod,

    #[msg("The request ID cannot be all zeroes")]
    InvalidRequestId,

    #[msg("The vendor address is invalid")]
    InvalidVendor,

    #[msg("The policy expiry must be in the future")]
    InvalidPolicyExpiry,

    #[msg("The Payment Channels program ID is incorrect")]
    InvalidPaymentChannelsProgram,

    #[msg("The Payment Channels program account is not executable")]
    PaymentChannelsProgramNotExecutable,

    #[msg("The associated token program ID is incorrect")]
    InvalidAssociatedTokenProgram,

    #[msg("The associated token program account is not executable")]
    AssociatedTokenProgramNotExecutable,

    #[msg("The token program account is not executable")]
    TokenProgramNotExecutable,

    #[msg("The supplied open slot is outside the permitted window")]
    InvalidOpenSlot,

    #[msg("The channel PDA does not match the upstream derivation")]
    InvalidChannelAddress,

    #[msg("The treasury token account is not its canonical associated token account")]
    InvalidTreasuryTokenAddress,

    #[msg("The channel escrow account is not its canonical associated token account")]
    InvalidChannelTokenAddress,

    #[msg("The event authority PDA is incorrect")]
    InvalidEventAuthority,

    #[msg("The supplied account is not a valid Payment Channels channel")]
    InvalidPaymentChannelAccount,

    #[msg("The channel payer does not match this treasury")]
    InvalidChannelPayer,

    #[msg("The channel mint does not match this treasury")]
    InvalidChannelMint,

    #[msg("The channel is not in the OPEN state")]
    InvalidChannelStatus,
}
