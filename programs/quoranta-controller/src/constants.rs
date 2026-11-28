use anchor_lang::prelude::Pubkey;

pub const TREASURY_SEED: &[u8] = b"treasury";
pub const AGENT_SEED: &[u8] = b"agent";
pub const VENDOR_SEED: &[u8] = b"vendor";
pub const REQUEST_SEED: &[u8] = b"request";

pub const OPEN_SLOT_WINDOW: u64 = 1_500;
pub const PAYMENT_CHANNELS_OPEN_DISCRIMINATOR: u8 = 1;

pub const PAYMENT_CHANNELS_PROGRAM_ID: Pubkey = Pubkey::new_from_array([
    167, 161, 251, 164, 235, 43, 9, 9, 147, 247, 210, 223, 214, 43, 137, 226, 184, 114, 7, 122, 99,
    159, 215, 215, 71, 168, 233, 159, 99, 212, 21, 174,
]);

pub const SPL_TOKEN_PROGRAM_ID: Pubkey = Pubkey::new_from_array([
    6, 221, 246, 225, 215, 101, 161, 147, 217, 203, 225, 70, 206, 235, 121, 172, 28, 180, 133, 237,
    95, 91, 55, 145, 58, 140, 245, 133, 126, 255, 0, 169,
]);

pub const TOKEN_2022_PROGRAM_ID: Pubkey = Pubkey::new_from_array([
    6, 221, 246, 225, 238, 117, 143, 222, 24, 66, 93, 188, 228, 108, 205, 218, 182, 26, 252, 77,
    131, 185, 13, 39, 254, 189, 249, 40, 216, 161, 139, 252,
]);

pub const ASSOCIATED_TOKEN_PROGRAM_ID: Pubkey = Pubkey::new_from_array([
    140, 151, 37, 143, 78, 36, 137, 241, 187, 61, 16, 41, 20, 142, 13, 131, 11, 90, 19, 153, 218,
    255, 16, 132, 4, 142, 123, 216, 219, 233, 248, 89,
]);

pub fn is_supported_token_program(program: &Pubkey) -> bool {
    program == &SPL_TOKEN_PROGRAM_ID || program == &TOKEN_2022_PROGRAM_ID
}
