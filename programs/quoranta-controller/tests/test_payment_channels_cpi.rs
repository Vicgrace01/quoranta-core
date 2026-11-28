use std::str::FromStr;

use anchor_lang::{
    prelude::{Clock, Pubkey},
    AccountDeserialize, InstructionData, ToAccountMetas,
};
use litesvm::LiteSVM;
use litesvm_token::{CreateAssociatedTokenAccount, CreateMint, MintTo};
use solana_instruction::{AccountMeta, Instruction};
use solana_keypair::Keypair;
use solana_message::Message;
use solana_signer::Signer;
use solana_transaction::Transaction;

use quoranta_controller::constants::{
    ASSOCIATED_TOKEN_PROGRAM_ID, PAYMENT_CHANNELS_PROGRAM_ID, TOKEN_2022_PROGRAM_ID,
};
use quoranta_controller::state::{AgentPolicy, Treasury, VendorPolicy};

const STARTING_BALANCE: u64 = 100_000_000;
const DEPOSIT: u64 = 70_000_000;
const SALT: u64 = 42;

fn send_ix(
    svm: &mut LiteSVM,
    fee_payer: &Keypair,
    signers: &[&dyn Signer],
    instruction: Instruction,
) {
    let message = Message::new(&[instruction], Some(&fee_payer.pubkey()));

    let transaction = Transaction::new(signers, message, svm.latest_blockhash());

    svm.send_transaction(transaction)
        .unwrap_or_else(|error| panic!("Transaction failed: {error:?}"));
}

fn token_balance(svm: &LiteSVM, address: &Pubkey) -> u64 {
    let account = svm.get_account(address).expect("Token account must exist");

    assert!(account.data.len() >= 72);

    u64::from_le_bytes(
        account.data[64..72]
            .try_into()
            .expect("SPL token amount field"),
    )
}

fn assert_custom_error<T: std::fmt::Debug, E: std::fmt::Debug>(
    result: Result<T, E>,
    expected_code: u32,
    label: &str,
) {
    let error = result.expect_err(&format!("{label}: transaction unexpectedly succeeded"));
    let rendered = format!("{error:?}");
    let expected = format!("Custom({expected_code})");

    assert!(
        rendered.contains(&expected),
        "{label}: expected {expected}, received {rendered}"
    );
}

fn read_anchor_account<T: AccountDeserialize>(svm: &LiteSVM, address: &Pubkey) -> T {
    let account = svm
        .get_account(address)
        .expect("Expected Anchor account to exist");

    let mut data: &[u8] = account.data.as_slice();

    T::try_deserialize(&mut data).expect("Anchor account deserialization failed")
}

fn assert_open_rejected(
    svm: &mut LiteSVM,
    owner: &Keypair,
    agent: &Keypair,
    treasury: Pubkey,
    agent_policy: Pubkey,
    vendor: Pubkey,
    vendor_policy: Pubkey,
    mint: Pubkey,
    treasury_token_account: Pubkey,
    request_id: [u8; 32],
    deposit: u64,
    salt: u64,
    expected_balance: u64,
    expected_error_code: u32,
    label: &str,
) {
    let open_slot = svm.get_sysvar::<Clock>().slot;
    let salt_bytes = salt.to_le_bytes();
    let open_slot_bytes = open_slot.to_le_bytes();

    let (channel, _) = Pubkey::find_program_address(
        &[
            b"channel",
            treasury.as_ref(),
            vendor.as_ref(),
            mint.as_ref(),
            agent.pubkey().as_ref(),
            &salt_bytes,
            &open_slot_bytes,
        ],
        &PAYMENT_CHANNELS_PROGRAM_ID,
    );

    let (channel_ata, _) = Pubkey::find_program_address(
        &[
            channel.as_ref(),
            TOKEN_2022_PROGRAM_ID.as_ref(),
            mint.as_ref(),
        ],
        &ASSOCIATED_TOKEN_PROGRAM_ID,
    );

    let (receipt, _) = Pubkey::find_program_address(
        &[
            b"request",
            treasury.as_ref(),
            agent.pubkey().as_ref(),
            request_id.as_ref(),
        ],
        &quoranta_controller::ID,
    );

    let instruction = build_open_ix(
        agent.pubkey(),
        treasury,
        agent_policy,
        vendor,
        vendor_policy,
        owner.pubkey(),
        receipt,
        mint,
        treasury_token_account,
        channel,
        channel_ata,
        request_id,
        deposit,
        salt,
        open_slot,
    );

    let signers: [&dyn Signer; 2] = [owner, agent];
    let transaction = Transaction::new(
        &signers,
        Message::new(&[instruction], Some(&owner.pubkey())),
        svm.latest_blockhash(),
    );

    assert_custom_error(
        svm.send_transaction(transaction),
        expected_error_code,
        label,
    );

    assert_eq!(
        token_balance(svm, &treasury_token_account),
        expected_balance,
        "{label}: treasury token balance changed"
    );

    assert!(
        svm.get_account(&channel).is_none(),
        "{label}: rejected request created a channel"
    );

    assert!(
        svm.get_account(&receipt).is_none(),
        "{label}: rejected request created a receipt"
    );

    println!("PASS: {label}");
}

fn assert_open_rejected_after_substitution(
    svm: &mut LiteSVM,
    owner: &Keypair,
    agent: &Keypair,
    treasury: Pubkey,
    agent_policy: Pubkey,
    vendor: Pubkey,
    vendor_policy: Pubkey,
    mint: Pubkey,
    treasury_token_account: Pubkey,
    request_id: [u8; 32],
    deposit: u64,
    salt: u64,
    target_account: Pubkey,
    expected_balance: u64,
    expected_error_code: u32,
    label: &str,
) {
    let open_slot = svm.get_sysvar::<Clock>().slot;
    let salt_bytes = salt.to_le_bytes();
    let open_slot_bytes = open_slot.to_le_bytes();

    let (channel, _) = Pubkey::find_program_address(
        &[
            b"channel",
            treasury.as_ref(),
            vendor.as_ref(),
            mint.as_ref(),
            agent.pubkey().as_ref(),
            &salt_bytes,
            &open_slot_bytes,
        ],
        &PAYMENT_CHANNELS_PROGRAM_ID,
    );

    let (channel_ata, _) = Pubkey::find_program_address(
        &[
            channel.as_ref(),
            TOKEN_2022_PROGRAM_ID.as_ref(),
            mint.as_ref(),
        ],
        &ASSOCIATED_TOKEN_PROGRAM_ID,
    );

    let (receipt, _) = Pubkey::find_program_address(
        &[
            b"request",
            treasury.as_ref(),
            agent.pubkey().as_ref(),
            request_id.as_ref(),
        ],
        &quoranta_controller::ID,
    );

    let mut instruction = build_open_ix(
        agent.pubkey(),
        treasury,
        agent_policy,
        vendor,
        vendor_policy,
        owner.pubkey(),
        receipt,
        mint,
        treasury_token_account,
        channel,
        channel_ata,
        request_id,
        deposit,
        salt,
        open_slot,
    );

    let matches = instruction
        .accounts
        .iter()
        .filter(|meta| meta.pubkey == target_account)
        .count();

    assert_eq!(
        matches, 1,
        "{label}: target account must occur exactly once"
    );

    let replacement = Keypair::new().pubkey();

    for meta in &mut instruction.accounts {
        if meta.pubkey == target_account {
            meta.pubkey = replacement;
        }
    }

    let signers: [&dyn Signer; 2] = [owner, agent];
    let transaction = Transaction::new(
        &signers,
        Message::new(&[instruction], Some(&owner.pubkey())),
        svm.latest_blockhash(),
    );

    assert_custom_error(
        svm.send_transaction(transaction),
        expected_error_code,
        label,
    );

    assert_eq!(
        token_balance(svm, &treasury_token_account),
        expected_balance,
        "{label}: treasury balance changed"
    );

    assert!(
        svm.get_account(&channel).is_none(),
        "{label}: a channel was created"
    );

    assert!(
        svm.get_account(&receipt).is_none(),
        "{label}: a request receipt was created"
    );

    println!("PASS: {label}");
}

fn assert_initialized_account_substitution(
    svm: &mut LiteSVM,
    owner: &Keypair,
    agent: &Keypair,
    treasury: Pubkey,
    agent_policy: Pubkey,
    vendor: Pubkey,
    vendor_policy: Pubkey,
    mint: Pubkey,
    treasury_token_account: Pubkey,
    request_id: [u8; 32],
    deposit: u64,
    salt: u64,
    account_index: usize,
    expected_original: Pubkey,
    replacement_account: Pubkey,
    expected_balance: u64,
    label: &str,
) {
    let open_slot = svm.get_sysvar::<Clock>().slot;

    let (channel, _) = Pubkey::find_program_address(
        &[
            b"channel",
            treasury.as_ref(),
            vendor.as_ref(),
            mint.as_ref(),
            agent.pubkey().as_ref(),
            &salt.to_le_bytes(),
            &open_slot.to_le_bytes(),
        ],
        &PAYMENT_CHANNELS_PROGRAM_ID,
    );

    let (channel_ata, _) = Pubkey::find_program_address(
        &[
            channel.as_ref(),
            TOKEN_2022_PROGRAM_ID.as_ref(),
            mint.as_ref(),
        ],
        &ASSOCIATED_TOKEN_PROGRAM_ID,
    );

    let (receipt, _) = Pubkey::find_program_address(
        &[
            b"request",
            treasury.as_ref(),
            agent.pubkey().as_ref(),
            request_id.as_ref(),
        ],
        &quoranta_controller::ID,
    );

    let mut instruction = build_open_ix(
        agent.pubkey(),
        treasury,
        agent_policy,
        vendor,
        vendor_policy,
        owner.pubkey(),
        receipt,
        mint,
        treasury_token_account,
        channel,
        channel_ata,
        request_id,
        deposit,
        salt,
        open_slot,
    );

    let meta = instruction
        .accounts
        .get_mut(account_index)
        .expect("Expected account position must exist");

    assert_eq!(
        meta.pubkey, expected_original,
        "{label}: unexpected original account at index {account_index}"
    );

    meta.pubkey = replacement_account;

    let signers: [&dyn Signer; 2] = [owner, agent];
    let transaction = Transaction::new(
        &signers,
        Message::new(&[instruction], Some(&owner.pubkey())),
        svm.latest_blockhash(),
    );

    assert_custom_error(svm.send_transaction(transaction), 2006, label);

    assert_eq!(
        token_balance(svm, &treasury_token_account),
        expected_balance,
        "{label}: treasury balance changed"
    );

    assert!(
        svm.get_account(&channel).is_none(),
        "{label}: channel unexpectedly created"
    );

    assert!(
        svm.get_account(&receipt).is_none(),
        "{label}: request receipt unexpectedly created"
    );

    println!("PASS: {label}");
}

fn build_open_ix(
    agent: Pubkey,
    treasury: Pubkey,
    agent_policy: Pubkey,
    vendor: Pubkey,
    vendor_policy: Pubkey,
    rent_payer: Pubkey,
    request_receipt: Pubkey,
    mint: Pubkey,
    treasury_token_account: Pubkey,
    channel: Pubkey,
    channel_token_account: Pubkey,
    request_id: [u8; 32],
    deposit: u64,
    salt: u64,
    open_slot: u64,
) -> Instruction {
    let system_program = Pubkey::from_str("11111111111111111111111111111111").unwrap();
    let rent = Pubkey::from_str("SysvarRent111111111111111111111111111111111").unwrap();

    let event_authority =
        Pubkey::find_program_address(&[b"event_authority"], &PAYMENT_CHANNELS_PROGRAM_ID).0;

    Instruction {
        program_id: quoranta_controller::ID,
        accounts: quoranta_controller::accounts::OpenAgentChannel {
            agent,
            treasury,
            agent_policy,
            vendor,
            vendor_policy,
            rent_payer,
            request_receipt,
            mint,
            treasury_token_account,
            channel,
            channel_token_account,
            token_program: TOKEN_2022_PROGRAM_ID,
            system_program,
            rent,
            associated_token_program: ASSOCIATED_TOKEN_PROGRAM_ID,
            event_authority,
            payment_channels_program: PAYMENT_CHANNELS_PROGRAM_ID,
        }
        .to_account_metas(None),
        data: quoranta_controller::instruction::OpenAgentChannel {
            request_id,
            deposit,
            grace_period: 3_600,
            salt,
            open_slot,
        }
        .data(),
    }
}

#[test]
fn treasury_pda_opens_real_payment_channel_and_moves_tokens() {
    let mut svm = LiteSVM::new();

    // Load the actual compiled Quoranta and upstream programs.
    let quoranta_so = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../target/deploy/quoranta_controller.so")
        .canonicalize()
        .expect("Quoranta SBF binary must exist");

    let quoranta_path = quoranta_so.to_str().unwrap();

    let payment_channels_path = std::env::var("PAYMENT_CHANNELS_SO")
        .expect("Set PAYMENT_CHANNELS_SO before running the test");

    svm.add_program_from_file(quoranta_controller::ID, quoranta_path)
        .expect("Load Quoranta program");

    svm.add_program_from_file(PAYMENT_CHANNELS_PROGRAM_ID, &payment_channels_path)
        .expect("Load pinned Payment Channels program");

    // Create and fund the organisation owner and agent.
    let owner = Keypair::new();
    let agent = Keypair::new();
    let vendor_keypair = Keypair::new();
    let vendor = vendor_keypair.pubkey();

    svm.airdrop(&vendor, 1_000_000_000)
        .expect("Fund vendor transaction fee payer");

    svm.airdrop(&owner.pubkey(), 10_000_000_000).unwrap();

    svm.airdrop(&agent.pubkey(), 1_000_000_000).unwrap();

    let owner_signers: [&dyn Signer; 1] = [&owner];

    let system_program = Pubkey::from_str("11111111111111111111111111111111").unwrap();

    let rent_sysvar = Pubkey::from_str("SysvarRent111111111111111111111111111111111").unwrap();

    // Create a six-decimal test stablecoin.
    let mint = CreateMint::new(&mut svm, &owner)
        .authority(&owner.pubkey())
        .decimals(6)
        .send()
        .expect("Create test mint");

    // Derive the organisation treasury PDA.
    let treasury_id = [7u8; 32];

    let (treasury, _) = Pubkey::find_program_address(
        &[b"treasury", owner.pubkey().as_ref(), treasury_id.as_ref()],
        &quoranta_controller::ID,
    );

    // Initialize treasury.
    let initialize_ix = Instruction {
        program_id: quoranta_controller::ID,
        accounts: quoranta_controller::accounts::InitializeTreasury {
            owner: owner.pubkey(),
            treasury,
            mint,
            token_program: TOKEN_2022_PROGRAM_ID,
            system_program,
        }
        .to_account_metas(None),
        data: quoranta_controller::instruction::InitializeTreasury { treasury_id }.data(),
    };

    send_ix(&mut svm, &owner, &owner_signers, initialize_ix);

    // Create the treasury's canonical ATA and fund it.
    let treasury_token_account = CreateAssociatedTokenAccount::new(&mut svm, &owner, &mint)
        .owner(&treasury)
        .send()
        .expect("Create treasury ATA");

    MintTo::new(
        &mut svm,
        &owner,
        &mint,
        &treasury_token_account,
        STARTING_BALANCE,
    )
    .owner(&owner)
    .send()
    .expect("Fund treasury ATA");

    assert_eq!(
        token_balance(&svm, &treasury_token_account),
        STARTING_BALANCE,
    );

    // Register the independently signing agent.
    let (agent_policy, _) = Pubkey::find_program_address(
        &[b"agent", treasury.as_ref(), agent.pubkey().as_ref()],
        &quoranta_controller::ID,
    );

    let now = svm.get_sysvar::<Clock>().unix_timestamp;

    let register_ix = Instruction {
        program_id: quoranta_controller::ID,
        accounts: quoranta_controller::accounts::RegisterAgent {
            owner: owner.pubkey(),
            treasury,
            agent: agent.pubkey(),
            agent_policy,
            system_program,
        }
        .to_account_metas(None),
        data: quoranta_controller::instruction::RegisterAgent {
            max_channel_deposit: 80_000_000,
            expires_at: now + 86_400,
        }
        .data(),
    };

    send_ix(&mut svm, &owner, &owner_signers, register_ix);

    // Allowlist the controlled demo vendor.
    let (vendor_policy, _) = Pubkey::find_program_address(
        &[b"vendor", treasury.as_ref(), vendor.as_ref()],
        &quoranta_controller::ID,
    );

    let allow_vendor_ix = Instruction {
        program_id: quoranta_controller::ID,
        accounts: quoranta_controller::accounts::AllowVendor {
            owner: owner.pubkey(),
            treasury,
            vendor,
            vendor_policy,
            system_program,
        }
        .to_account_metas(None),
        data: quoranta_controller::instruction::AllowVendor {}.data(),
    };

    send_ix(&mut svm, &owner, &owner_signers, allow_vendor_ix);

    // Derive all upstream Payment Channels addresses.
    let open_slot = svm.get_sysvar::<Clock>().slot;
    let salt_bytes = SALT.to_le_bytes();
    let open_slot_bytes = open_slot.to_le_bytes();

    let (channel, _) = Pubkey::find_program_address(
        &[
            b"channel",
            treasury.as_ref(),
            vendor.as_ref(),
            mint.as_ref(),
            agent.pubkey().as_ref(),
            &salt_bytes,
            &open_slot_bytes,
        ],
        &PAYMENT_CHANNELS_PROGRAM_ID,
    );

    let (channel_token_account, _) = Pubkey::find_program_address(
        &[
            channel.as_ref(),
            TOKEN_2022_PROGRAM_ID.as_ref(),
            mint.as_ref(),
        ],
        &ASSOCIATED_TOKEN_PROGRAM_ID,
    );

    let (event_authority, _) =
        Pubkey::find_program_address(&[b"event_authority"], &PAYMENT_CHANNELS_PROGRAM_ID);

    let request_id = [9u8; 32];

    let (request_receipt, _) = Pubkey::find_program_address(
        &[
            b"request",
            treasury.as_ref(),
            agent.pubkey().as_ref(),
            request_id.as_ref(),
        ],
        &quoranta_controller::ID,
    );

    // Agent requests a $70 channel. Owner pays SOL rent separately.
    let open_ix = Instruction {
        program_id: quoranta_controller::ID,
        accounts: quoranta_controller::accounts::OpenAgentChannel {
            agent: agent.pubkey(),
            treasury,
            agent_policy,
            vendor,
            vendor_policy,
            rent_payer: owner.pubkey(),
            request_receipt,
            mint,
            treasury_token_account,
            channel,
            channel_token_account,
            token_program: TOKEN_2022_PROGRAM_ID,
            system_program,
            rent: rent_sysvar,
            associated_token_program: ASSOCIATED_TOKEN_PROGRAM_ID,
            event_authority,
            payment_channels_program: PAYMENT_CHANNELS_PROGRAM_ID,
        }
        .to_account_metas(None),
        data: quoranta_controller::instruction::OpenAgentChannel {
            request_id,
            deposit: DEPOSIT,
            grace_period: 3_600,
            salt: SALT,
            open_slot,
        }
        .data(),
    };

    let open_signers: [&dyn Signer; 2] = [&owner, &agent];

    send_ix(&mut svm, &owner, &open_signers, open_ix);

    // Assert that real token movement and channel creation occurred.
    assert_eq!(
        token_balance(&svm, &treasury_token_account),
        STARTING_BALANCE - DEPOSIT,
        "Treasury must lose exactly the channel deposit",
    );

    assert_eq!(
        token_balance(&svm, &channel_token_account),
        DEPOSIT,
        "Payment Channels escrow must receive the exact deposit",
    );

    let channel_account = svm
        .get_account(&channel)
        .expect("Payment Channels PDA must exist");

    assert_eq!(
        channel_account.owner, PAYMENT_CHANNELS_PROGRAM_ID,
        "Channel must be owned by the real Payment Channels program",
    );

    assert_eq!(
        channel_account.data.len(),
        256,
        "Channel must have the upstream Channel account layout",
    );

    let receipt_account = svm
        .get_account(&request_receipt)
        .expect("Quoranta request receipt must exist");

    assert_eq!(receipt_account.owner, quoranta_controller::ID,);

    // SECURITY 1: request replay.
    // Reusing the same request ID must fail even with a different salt/channel PDA.
    let replay_salt = SALT + 1;
    let replay_slot = svm.get_sysvar::<Clock>().slot;

    let (replay_channel, _) = Pubkey::find_program_address(
        &[
            b"channel",
            treasury.as_ref(),
            vendor.as_ref(),
            mint.as_ref(),
            agent.pubkey().as_ref(),
            &replay_salt.to_le_bytes(),
            &replay_slot.to_le_bytes(),
        ],
        &PAYMENT_CHANNELS_PROGRAM_ID,
    );

    let (replay_ata, _) = Pubkey::find_program_address(
        &[
            replay_channel.as_ref(),
            TOKEN_2022_PROGRAM_ID.as_ref(),
            mint.as_ref(),
        ],
        &ASSOCIATED_TOKEN_PROGRAM_ID,
    );

    let replay_ix = build_open_ix(
        agent.pubkey(),
        treasury,
        agent_policy,
        vendor,
        vendor_policy,
        owner.pubkey(),
        request_receipt,
        mint,
        treasury_token_account,
        replay_channel,
        replay_ata,
        request_id,
        10_000_000,
        replay_salt,
        replay_slot,
    );

    let replay_signers: [&dyn Signer; 2] = [&owner, &agent];
    let replay_tx = Transaction::new(
        &replay_signers,
        Message::new(&[replay_ix], Some(&owner.pubkey())),
        svm.latest_blockhash(),
    );

    assert!(
        svm.send_transaction(replay_tx).is_err(),
        "Reused request ID must be rejected"
    );
    assert!(svm.get_account(&replay_channel).is_none());
    assert_eq!(
        token_balance(&svm, &treasury_token_account),
        STARTING_BALANCE - DEPOSIT,
    );
    println!("PASS: duplicate request ID rejected");

    // SECURITY 2: a second, independently registered agent cannot
    // open a 70-token channel when only 30 tokens remain in the treasury.
    let agent2 = Keypair::new();

    let (agent2_policy, _) = Pubkey::find_program_address(
        &[b"agent", treasury.as_ref(), agent2.pubkey().as_ref()],
        &quoranta_controller::ID,
    );

    let register_agent2_ix = Instruction {
        program_id: quoranta_controller::ID,
        accounts: quoranta_controller::accounts::RegisterAgent {
            owner: owner.pubkey(),
            treasury,
            agent: agent2.pubkey(),
            agent_policy: agent2_policy,
            system_program,
        }
        .to_account_metas(None),
        data: quoranta_controller::instruction::RegisterAgent {
            max_channel_deposit: 80_000_000,
            expires_at: now + 86_400,
        }
        .data(),
    };

    send_ix(&mut svm, &owner, &owner_signers, register_agent2_ix);

    let request2 = [10u8; 32];
    let salt2 = SALT + 2;
    let slot2 = svm.get_sysvar::<Clock>().slot;

    let (channel2, _) = Pubkey::find_program_address(
        &[
            b"channel",
            treasury.as_ref(),
            vendor.as_ref(),
            mint.as_ref(),
            agent2.pubkey().as_ref(),
            &salt2.to_le_bytes(),
            &slot2.to_le_bytes(),
        ],
        &PAYMENT_CHANNELS_PROGRAM_ID,
    );

    let (channel2_ata, _) = Pubkey::find_program_address(
        &[
            channel2.as_ref(),
            TOKEN_2022_PROGRAM_ID.as_ref(),
            mint.as_ref(),
        ],
        &ASSOCIATED_TOKEN_PROGRAM_ID,
    );

    let (receipt2, _) = Pubkey::find_program_address(
        &[
            b"request",
            treasury.as_ref(),
            agent2.pubkey().as_ref(),
            request2.as_ref(),
        ],
        &quoranta_controller::ID,
    );

    let competing_ix = build_open_ix(
        agent2.pubkey(),
        treasury,
        agent2_policy,
        vendor,
        vendor_policy,
        owner.pubkey(),
        receipt2,
        mint,
        treasury_token_account,
        channel2,
        channel2_ata,
        request2,
        DEPOSIT,
        salt2,
        slot2,
    );

    let competing_signers: [&dyn Signer; 2] = [&owner, &agent2];
    let competing_tx = Transaction::new(
        &competing_signers,
        Message::new(&[competing_ix], Some(&owner.pubkey())),
        svm.latest_blockhash(),
    );

    assert!(
        svm.send_transaction(competing_tx).is_err(),
        "Second agent must not overspend the shared treasury"
    );
    assert_eq!(
        token_balance(&svm, &treasury_token_account),
        STARTING_BALANCE - DEPOSIT,
    );
    assert!(svm.get_account(&channel2).is_none());
    assert!(svm.get_account(&receipt2).is_none());
    println!("PASS: shared treasury rejects unaffordable channel");

    // SECURITY 3: owner revokes the first agent. Its next request must fail.
    let revoke_ix = Instruction {
        program_id: quoranta_controller::ID,
        accounts: quoranta_controller::accounts::SetAgentPolicy {
            owner: owner.pubkey(),
            treasury,
            agent: agent.pubkey(),
            agent_policy,
        }
        .to_account_metas(None),
        data: quoranta_controller::instruction::SetAgentPolicy {
            active: false,
            max_channel_deposit: 80_000_000,
            expires_at: now + 86_400,
        }
        .data(),
    };

    send_ix(&mut svm, &owner, &owner_signers, revoke_ix);

    let revoked_request = [11u8; 32];
    let revoked_salt = SALT + 3;
    let revoked_slot = svm.get_sysvar::<Clock>().slot;

    let (revoked_channel, _) = Pubkey::find_program_address(
        &[
            b"channel",
            treasury.as_ref(),
            vendor.as_ref(),
            mint.as_ref(),
            agent.pubkey().as_ref(),
            &revoked_salt.to_le_bytes(),
            &revoked_slot.to_le_bytes(),
        ],
        &PAYMENT_CHANNELS_PROGRAM_ID,
    );

    let (revoked_ata, _) = Pubkey::find_program_address(
        &[
            revoked_channel.as_ref(),
            TOKEN_2022_PROGRAM_ID.as_ref(),
            mint.as_ref(),
        ],
        &ASSOCIATED_TOKEN_PROGRAM_ID,
    );

    let (revoked_receipt, _) = Pubkey::find_program_address(
        &[
            b"request",
            treasury.as_ref(),
            agent.pubkey().as_ref(),
            revoked_request.as_ref(),
        ],
        &quoranta_controller::ID,
    );

    let revoked_ix = build_open_ix(
        agent.pubkey(),
        treasury,
        agent_policy,
        vendor,
        vendor_policy,
        owner.pubkey(),
        revoked_receipt,
        mint,
        treasury_token_account,
        revoked_channel,
        revoked_ata,
        revoked_request,
        10_000_000,
        revoked_salt,
        revoked_slot,
    );

    let revoked_signers: [&dyn Signer; 2] = [&owner, &agent];
    let revoked_tx = Transaction::new(
        &revoked_signers,
        Message::new(&[revoked_ix], Some(&owner.pubkey())),
        svm.latest_blockhash(),
    );

    assert!(
        svm.send_transaction(revoked_tx).is_err(),
        "Revoked agent must be blocked"
    );
    assert_eq!(
        token_balance(&svm, &treasury_token_account),
        STARTING_BALANCE - DEPOSIT,
    );
    assert!(svm.get_account(&revoked_channel).is_none());
    assert!(svm.get_account(&revoked_receipt).is_none());
    println!("PASS: revoked agent blocked");

    // SECURITY 4: Unauthorized signers cannot modify treasury policies.
    let attacker = Keypair::new();
    let current_time = svm.get_sysvar::<Clock>().unix_timestamp;

    let unauthorized_agent_ix = Instruction {
        program_id: quoranta_controller::ID,
        accounts: quoranta_controller::accounts::SetAgentPolicy {
            owner: attacker.pubkey(),
            treasury,
            agent: agent.pubkey(),
            agent_policy,
        }
        .to_account_metas(None),
        data: quoranta_controller::instruction::SetAgentPolicy {
            active: true,
            max_channel_deposit: 80_000_000,
            expires_at: current_time + 86_400,
        }
        .data(),
    };

    let attacker_signers: [&dyn Signer; 2] = [&owner, &attacker];
    let unauthorized_agent_tx = Transaction::new(
        &attacker_signers,
        Message::new(&[unauthorized_agent_ix], Some(&owner.pubkey())),
        svm.latest_blockhash(),
    );

    assert_custom_error(
        svm.send_transaction(unauthorized_agent_tx),
        2006,
        "unauthorized agent policy update",
    );
    assert!(
        !read_anchor_account::<AgentPolicy>(&svm, &agent_policy).active,
        "Unauthorized signer changed the revoked agent policy"
    );

    let unauthorized_vendor_ix = Instruction {
        program_id: quoranta_controller::ID,
        accounts: quoranta_controller::accounts::SetVendorStatus {
            owner: attacker.pubkey(),
            treasury,
            vendor,
            vendor_policy,
        }
        .to_account_metas(None),
        data: quoranta_controller::instruction::SetVendorStatus { active: false }.data(),
    };

    let unauthorized_vendor_tx = Transaction::new(
        &attacker_signers,
        Message::new(&[unauthorized_vendor_ix], Some(&owner.pubkey())),
        svm.latest_blockhash(),
    );

    assert_custom_error(
        svm.send_transaction(unauthorized_vendor_tx),
        2006,
        "unauthorized vendor policy update",
    );
    assert!(
        read_anchor_account::<VendorPolicy>(&svm, &vendor_policy).active,
        "Unauthorized signer changed vendor status"
    );

    let unauthorized_pause_ix = Instruction {
        program_id: quoranta_controller::ID,
        accounts: quoranta_controller::accounts::SetTreasuryPaused {
            owner: attacker.pubkey(),
            treasury,
        }
        .to_account_metas(None),
        data: quoranta_controller::instruction::SetTreasuryPaused { paused: true }.data(),
    };

    let unauthorized_pause_tx = Transaction::new(
        &attacker_signers,
        Message::new(&[unauthorized_pause_ix], Some(&owner.pubkey())),
        svm.latest_blockhash(),
    );

    assert_custom_error(
        svm.send_transaction(unauthorized_pause_tx),
        2006,
        "unauthorized treasury pause",
    );
    assert!(
        !read_anchor_account::<Treasury>(&svm, &treasury).paused,
        "Unauthorized signer paused the treasury"
    );

    println!("PASS: unauthorized policy changes rejected");

    // Reactivate the legitimate agent before testing the remaining policies.
    let clock = svm.get_sysvar::<Clock>();
    let active_expiry = clock.unix_timestamp + 86_400;

    let reactivate_agent_ix = Instruction {
        program_id: quoranta_controller::ID,
        accounts: quoranta_controller::accounts::SetAgentPolicy {
            owner: owner.pubkey(),
            treasury,
            agent: agent.pubkey(),
            agent_policy,
        }
        .to_account_metas(None),
        data: quoranta_controller::instruction::SetAgentPolicy {
            active: true,
            max_channel_deposit: 80_000_000,
            expires_at: active_expiry,
        }
        .data(),
    };

    send_ix(&mut svm, &owner, &owner_signers, reactivate_agent_ix);

    let unchanged_balance = STARTING_BALANCE - DEPOSIT;

    // SECURITY 5: A deposit above the agent's per-channel limit is rejected.
    let cap_ix = Instruction {
        program_id: quoranta_controller::ID,
        accounts: quoranta_controller::accounts::SetAgentPolicy {
            owner: owner.pubkey(),
            treasury,
            agent: agent.pubkey(),
            agent_policy,
        }
        .to_account_metas(None),
        data: quoranta_controller::instruction::SetAgentPolicy {
            active: true,
            max_channel_deposit: 5_000_000,
            expires_at: active_expiry,
        }
        .data(),
    };

    send_ix(&mut svm, &owner, &owner_signers, cap_ix);

    assert_open_rejected(
        &mut svm,
        &owner,
        &agent,
        treasury,
        agent_policy,
        vendor,
        vendor_policy,
        mint,
        treasury_token_account,
        [21u8; 32],
        10_000_000,
        SALT + 4,
        unchanged_balance,
        6006,
        "agent deposit cap enforced",
    );

    // SECURITY 6: An otherwise-active agent is rejected after expiry.
    let before_expiry = svm.get_sysvar::<Clock>();
    let short_expiry = before_expiry.unix_timestamp + 5;

    let short_policy_ix = Instruction {
        program_id: quoranta_controller::ID,
        accounts: quoranta_controller::accounts::SetAgentPolicy {
            owner: owner.pubkey(),
            treasury,
            agent: agent.pubkey(),
            agent_policy,
        }
        .to_account_metas(None),
        data: quoranta_controller::instruction::SetAgentPolicy {
            active: true,
            max_channel_deposit: 80_000_000,
            expires_at: short_expiry,
        }
        .data(),
    };

    send_ix(&mut svm, &owner, &owner_signers, short_policy_ix);

    let mut expired_clock = svm.get_sysvar::<Clock>();
    expired_clock.unix_timestamp = short_expiry + 1;
    svm.set_sysvar(&expired_clock);

    assert_open_rejected(
        &mut svm,
        &owner,
        &agent,
        treasury,
        agent_policy,
        vendor,
        vendor_policy,
        mint,
        treasury_token_account,
        [22u8; 32],
        10_000_000,
        SALT + 5,
        unchanged_balance,
        6005,
        "expired agent rejected",
    );

    // Refresh the agent policy for the vendor and pause tests.
    let refreshed_clock = svm.get_sysvar::<Clock>();
    let refreshed_expiry = refreshed_clock.unix_timestamp + 86_400;

    let refresh_agent_ix = Instruction {
        program_id: quoranta_controller::ID,
        accounts: quoranta_controller::accounts::SetAgentPolicy {
            owner: owner.pubkey(),
            treasury,
            agent: agent.pubkey(),
            agent_policy,
        }
        .to_account_metas(None),
        data: quoranta_controller::instruction::SetAgentPolicy {
            active: true,
            max_channel_deposit: 80_000_000,
            expires_at: refreshed_expiry,
        }
        .data(),
    };

    send_ix(&mut svm, &owner, &owner_signers, refresh_agent_ix);

    // SECURITY 7: A revoked vendor cannot receive new channels.
    let revoke_vendor_ix = Instruction {
        program_id: quoranta_controller::ID,
        accounts: quoranta_controller::accounts::SetVendorStatus {
            owner: owner.pubkey(),
            treasury,
            vendor,
            vendor_policy,
        }
        .to_account_metas(None),
        data: quoranta_controller::instruction::SetVendorStatus { active: false }.data(),
    };

    send_ix(&mut svm, &owner, &owner_signers, revoke_vendor_ix);

    assert!(
        !read_anchor_account::<VendorPolicy>(&svm, &vendor_policy).active,
        "Vendor revocation was not persisted"
    );

    assert_open_rejected(
        &mut svm,
        &owner,
        &agent,
        treasury,
        agent_policy,
        vendor,
        vendor_policy,
        mint,
        treasury_token_account,
        [23u8; 32],
        10_000_000,
        SALT + 6,
        unchanged_balance,
        6007,
        "revoked vendor rejected",
    );

    // Restore vendor access before testing the treasury-wide pause.
    let restore_vendor_ix = Instruction {
        program_id: quoranta_controller::ID,
        accounts: quoranta_controller::accounts::SetVendorStatus {
            owner: owner.pubkey(),
            treasury,
            vendor,
            vendor_policy,
        }
        .to_account_metas(None),
        data: quoranta_controller::instruction::SetVendorStatus { active: true }.data(),
    };

    send_ix(&mut svm, &owner, &owner_signers, restore_vendor_ix);

    // SECURITY 8: Pausing a treasury blocks all new channel requests.
    let pause_ix = Instruction {
        program_id: quoranta_controller::ID,
        accounts: quoranta_controller::accounts::SetTreasuryPaused {
            owner: owner.pubkey(),
            treasury,
        }
        .to_account_metas(None),
        data: quoranta_controller::instruction::SetTreasuryPaused { paused: true }.data(),
    };

    send_ix(&mut svm, &owner, &owner_signers, pause_ix);

    assert!(
        read_anchor_account::<Treasury>(&svm, &treasury).paused,
        "Treasury pause was not persisted"
    );

    assert_open_rejected(
        &mut svm,
        &owner,
        &agent,
        treasury,
        agent_policy,
        vendor,
        vendor_policy,
        mint,
        treasury_token_account,
        [24u8; 32],
        10_000_000,
        SALT + 7,
        unchanged_balance,
        6003,
        "paused treasury rejects new channels",
    );

    // Restore the treasury to its normal state for the remaining lifecycle test.
    let unpause_ix = Instruction {
        program_id: quoranta_controller::ID,
        accounts: quoranta_controller::accounts::SetTreasuryPaused {
            owner: owner.pubkey(),
            treasury,
        }
        .to_account_metas(None),
        data: quoranta_controller::instruction::SetTreasuryPaused { paused: false }.data(),
    };

    send_ix(&mut svm, &owner, &owner_signers, unpause_ix);

    assert!(
        !read_anchor_account::<Treasury>(&svm, &treasury).paused,
        "Treasury did not return to the unpaused state"
    );

    println!("PASS: all policy hardening checks completed");

    // Create a second real allowlisted vendor for account substitution tests.
    let alternate_vendor = Keypair::new();

    let (alternate_vendor_policy, _) = Pubkey::find_program_address(
        &[
            b"vendor",
            treasury.as_ref(),
            alternate_vendor.pubkey().as_ref(),
        ],
        &quoranta_controller::ID,
    );

    let allow_alternate_vendor_ix = Instruction {
        program_id: quoranta_controller::ID,
        accounts: quoranta_controller::accounts::AllowVendor {
            owner: owner.pubkey(),
            treasury,
            vendor: alternate_vendor.pubkey(),
            vendor_policy: alternate_vendor_policy,
            system_program,
        }
        .to_account_metas(None),
        data: quoranta_controller::instruction::AllowVendor {}.data(),
    };

    send_ix(&mut svm, &owner, &owner_signers, allow_alternate_vendor_ix);

    assert!(
        read_anchor_account::<VendorPolicy>(&svm, &alternate_vendor_policy).active,
        "Second vendor policy should be initialized and active"
    );

    // SECURITY 16: An initialized policy for another agent cannot be substituted.
    assert_initialized_account_substitution(
        &mut svm,
        &owner,
        &agent,
        treasury,
        agent_policy,
        vendor,
        vendor_policy,
        mint,
        treasury_token_account,
        [32u8; 32],
        10_000_000,
        SALT + 15,
        2,
        agent_policy,
        agent2_policy,
        unchanged_balance,
        "initialized policy belonging to another agent rejected",
    );

    // SECURITY 17: An initialized policy for another vendor cannot be substituted.
    assert_initialized_account_substitution(
        &mut svm,
        &owner,
        &agent,
        treasury,
        agent_policy,
        vendor,
        vendor_policy,
        mint,
        treasury_token_account,
        [33u8; 32],
        10_000_000,
        SALT + 16,
        4,
        vendor_policy,
        alternate_vendor_policy,
        unchanged_balance,
        "initialized policy belonging to another vendor rejected",
    );

    // SECURITY 9: Incorrect agent-policy PDA is rejected.
    assert_open_rejected_after_substitution(
        &mut svm,
        &owner,
        &agent,
        treasury,
        agent_policy,
        vendor,
        vendor_policy,
        mint,
        treasury_token_account,
        [25u8; 32],
        10_000_000,
        SALT + 8,
        agent_policy,
        unchanged_balance,
        3012,
        "incorrect agent-policy PDA rejected",
    );

    // SECURITY 10: Incorrect vendor-policy PDA is rejected.
    assert_open_rejected_after_substitution(
        &mut svm,
        &owner,
        &agent,
        treasury,
        agent_policy,
        vendor,
        vendor_policy,
        mint,
        treasury_token_account,
        [26u8; 32],
        10_000_000,
        SALT + 9,
        vendor_policy,
        unchanged_balance,
        3012,
        "incorrect vendor-policy PDA rejected",
    );

    // SECURITY 11: Incorrect request-receipt PDA is rejected.
    let (receipt_to_replace, _) = Pubkey::find_program_address(
        &[
            b"request",
            treasury.as_ref(),
            agent.pubkey().as_ref(),
            &[27u8; 32],
        ],
        &quoranta_controller::ID,
    );

    assert_open_rejected_after_substitution(
        &mut svm,
        &owner,
        &agent,
        treasury,
        agent_policy,
        vendor,
        vendor_policy,
        mint,
        treasury_token_account,
        [27u8; 32],
        10_000_000,
        SALT + 10,
        receipt_to_replace,
        unchanged_balance,
        2006,
        "incorrect request-receipt PDA rejected",
    );

    // SECURITY 12: Incorrect upstream channel PDA is rejected.
    let channel_salt = SALT + 11;
    let channel_slot = svm.get_sysvar::<Clock>().slot;

    let (channel_to_replace, _) = Pubkey::find_program_address(
        &[
            b"channel",
            treasury.as_ref(),
            vendor.as_ref(),
            mint.as_ref(),
            agent.pubkey().as_ref(),
            &channel_salt.to_le_bytes(),
            &channel_slot.to_le_bytes(),
        ],
        &PAYMENT_CHANNELS_PROGRAM_ID,
    );

    assert_open_rejected_after_substitution(
        &mut svm,
        &owner,
        &agent,
        treasury,
        agent_policy,
        vendor,
        vendor_policy,
        mint,
        treasury_token_account,
        [28u8; 32],
        10_000_000,
        channel_salt,
        channel_to_replace,
        unchanged_balance,
        6019,
        "incorrect channel PDA rejected",
    );

    // SECURITY 13: Non-canonical treasury token account is rejected.
    assert_open_rejected_after_substitution(
        &mut svm,
        &owner,
        &agent,
        treasury,
        agent_policy,
        vendor,
        vendor_policy,
        mint,
        treasury_token_account,
        [29u8; 32],
        10_000_000,
        SALT + 12,
        treasury_token_account,
        unchanged_balance,
        6020,
        "incorrect treasury token account rejected",
    );

    // SECURITY 14: Non-canonical channel escrow ATA is rejected.
    let escrow_salt = SALT + 13;
    let escrow_slot = svm.get_sysvar::<Clock>().slot;
    let (escrow_channel, _) = Pubkey::find_program_address(
        &[
            b"channel",
            treasury.as_ref(),
            vendor.as_ref(),
            mint.as_ref(),
            agent.pubkey().as_ref(),
            &escrow_salt.to_le_bytes(),
            &escrow_slot.to_le_bytes(),
        ],
        &PAYMENT_CHANNELS_PROGRAM_ID,
    );

    let (escrow_to_replace, _) = Pubkey::find_program_address(
        &[
            escrow_channel.as_ref(),
            TOKEN_2022_PROGRAM_ID.as_ref(),
            mint.as_ref(),
        ],
        &ASSOCIATED_TOKEN_PROGRAM_ID,
    );

    assert_open_rejected_after_substitution(
        &mut svm,
        &owner,
        &agent,
        treasury,
        agent_policy,
        vendor,
        vendor_policy,
        mint,
        treasury_token_account,
        [30u8; 32],
        10_000_000,
        escrow_salt,
        escrow_to_replace,
        unchanged_balance,
        6021,
        "incorrect channel escrow ATA rejected",
    );

    // SECURITY 15: Incorrect upstream event-authority PDA is rejected.
    let event_authority =
        Pubkey::find_program_address(&[b"event_authority"], &PAYMENT_CHANNELS_PROGRAM_ID).0;

    assert_open_rejected_after_substitution(
        &mut svm,
        &owner,
        &agent,
        treasury,
        agent_policy,
        vendor,
        vendor_policy,
        mint,
        treasury_token_account,
        [31u8; 32],
        10_000_000,
        SALT + 14,
        event_authority,
        unchanged_balance,
        6022,
        "incorrect event-authority PDA rejected",
    );

    // Settle a cumulative 25-token voucher signed by the authorized agent.
    const SETTLED_AMOUNT: u64 = 25_000_000;

    let mut voucher = Vec::with_capacity(50);
    voucher.extend_from_slice(&[0x56, 0x01]);
    voucher.extend_from_slice(channel.as_ref());
    voucher.extend_from_slice(&SETTLED_AMOUNT.to_le_bytes());
    voucher.extend_from_slice(&0i64.to_le_bytes());

    let signature = agent.sign_message(&voucher);

    // Canonical Ed25519 single-signature precompile layout.
    let mut ed_data = Vec::with_capacity(162);
    ed_data.extend_from_slice(&[1, 0]);
    ed_data.extend_from_slice(&48u16.to_le_bytes());
    ed_data.extend_from_slice(&u16::MAX.to_le_bytes());
    ed_data.extend_from_slice(&16u16.to_le_bytes());
    ed_data.extend_from_slice(&u16::MAX.to_le_bytes());
    ed_data.extend_from_slice(&112u16.to_le_bytes());
    ed_data.extend_from_slice(&50u16.to_le_bytes());
    ed_data.extend_from_slice(&u16::MAX.to_le_bytes());
    ed_data.extend_from_slice(agent.pubkey().as_ref());
    ed_data.extend_from_slice(signature.as_ref());
    ed_data.extend_from_slice(&voucher);

    let ed25519_program = Pubkey::from_str("Ed25519SigVerify111111111111111111111111111").unwrap();

    let ed25519_ix = Instruction {
        program_id: ed25519_program,
        accounts: vec![],
        data: ed_data,
    };

    let instructions_sysvar =
        Pubkey::from_str("Sysvar1nstructions1111111111111111111111111").unwrap();

    // Payment Channels SettleAndSeal: discriminator 4, has_voucher = 1.
    let settle_and_seal_ix = Instruction {
        program_id: PAYMENT_CHANNELS_PROGRAM_ID,
        accounts: vec![
            AccountMeta::new_readonly(vendor, true),
            AccountMeta::new(channel, false),
            AccountMeta::new_readonly(instructions_sysvar, false),
        ],
        data: vec![4, 1],
    };

    // The Ed25519 verification instruction immediately precedes settlement.
    let settlement_tx = Transaction::new(
        &[&vendor_keypair],
        Message::new(&[ed25519_ix, settle_and_seal_ix], Some(&vendor)),
        svm.latest_blockhash(),
    );

    svm.send_transaction(settlement_tx)
        .unwrap_or_else(|e| panic!("Voucher settlement failed: {e:?}"));

    assert_eq!(
        token_balance(&svm, &channel_token_account),
        DEPOSIT,
        "Sealing must not itself distribute escrow funds",
    );

    assert_eq!(
        token_balance(&svm, &treasury_token_account),
        STARTING_BALANCE - DEPOSIT,
    );

    println!("PASS: agent-signed 25-token voucher accepted");
    println!("PASS: vendor successfully sealed channel");
    println!("PASS: escrow remains intact pending distribution");

    println!("==============================================");
    println!(" QUORANTA SETTLEMENT AND SEAL PASSED");
    println!("==============================================");
    println!("Settled: {SETTLED_AMOUNT}");

    // ------------------------------------------------------------
    // FINAL DISTRIBUTION
    //
    // Opened:      70 test tokens
    // Settled:     25 test tokens
    // Vendor:      receives 25
    // Original payer (Quoranta Treasury PDA): receives 45 refund
    // Protocol treasury: receives any irreducible residual
    // ------------------------------------------------------------

    // Select the protocol treasury owner for the Payment Channels binary
    // loaded by LiteSVM. Localnet defaults to the 0xBEEF sentinel; a
    // mainnet-backed Surfpool test supplies the deployed owner's address.
    let protocol_treasury_owner = match std::env::var("PAYMENT_CHANNELS_TREASURY_OWNER") {
        Ok(value) => Pubkey::from_str(&value)
            .expect("PAYMENT_CHANNELS_TREASURY_OWNER must be a valid public key"),
        Err(std::env::VarError::NotPresent) => {
            let mut bytes = [0u8; 32];

            for pair in bytes.chunks_exact_mut(2) {
                pair.copy_from_slice(&[0xBE, 0xEF]);
            }

            Pubkey::new_from_array(bytes)
        }
        Err(error) => panic!("Cannot read PAYMENT_CHANNELS_TREASURY_OWNER: {error}"),
    };

    // Canonical vendor ATA for the same Token-2022 mint.
    let vendor_token_account = CreateAssociatedTokenAccount::new(&mut svm, &owner, &mint)
        .owner(&vendor)
        .token_program_id(&TOKEN_2022_PROGRAM_ID)
        .send()
        .expect("Create vendor Token-2022 ATA");

    // Canonical protocol treasury ATA required by Payment Channels.
    let protocol_treasury_token_account =
        CreateAssociatedTokenAccount::new(&mut svm, &owner, &mint)
            .owner(&protocol_treasury_owner)
            .token_program_id(&TOKEN_2022_PROGRAM_ID)
            .send()
            .expect("Create protocol treasury Token-2022 ATA");

    assert_eq!(token_balance(&svm, &vendor_token_account), 0);

    assert_eq!(token_balance(&svm, &protocol_treasury_token_account), 0,);

    // Payment Channels Distribute = discriminator 7.
    // Empty recipient preimage: count = 0.
    // Therefore the vendor receives the full settled amount.
    let mut distribute_data = vec![7u8];
    distribute_data.extend_from_slice(&0u32.to_le_bytes());

    // Exact upstream account order:
    // channel, payer, rent_payer, channel ATA, payer ATA,
    // payee ATA, protocol treasury ATA, mint, token program,
    // event authority, self program.
    let distribute_ix = Instruction {
        program_id: PAYMENT_CHANNELS_PROGRAM_ID,
        accounts: vec![
            AccountMeta::new(channel, false),
            AccountMeta::new_readonly(treasury, false),
            AccountMeta::new(owner.pubkey(), false),
            AccountMeta::new(channel_token_account, false),
            AccountMeta::new(treasury_token_account, false),
            AccountMeta::new(vendor_token_account, false),
            AccountMeta::new(protocol_treasury_token_account, false),
            AccountMeta::new_readonly(mint, false),
            AccountMeta::new_readonly(TOKEN_2022_PROGRAM_ID, false),
            AccountMeta::new_readonly(event_authority, false),
            AccountMeta::new_readonly(PAYMENT_CHANNELS_PROGRAM_ID, false),
        ],
        data: distribute_data,
    };

    // Distribution is permissionless; owner only pays the transaction fee.
    send_ix(&mut svm, &owner, &owner_signers, distribute_ix);

    // Final token accounting.
    let final_treasury_balance = token_balance(&svm, &treasury_token_account);

    let final_vendor_balance = token_balance(&svm, &vendor_token_account);

    let final_protocol_treasury_balance = token_balance(&svm, &protocol_treasury_token_account);

    assert_eq!(
        final_treasury_balance,
        STARTING_BALANCE - SETTLED_AMOUNT,
        "Quoranta Treasury must recover the unused 45-token deposit",
    );

    assert_eq!(
        final_vendor_balance, SETTLED_AMOUNT,
        "Vendor must receive the settled 25 tokens",
    );

    assert_eq!(
        final_protocol_treasury_balance, 0,
        "No residual should exist with a 100% payee allocation",
    );

    // A sealed distribution closes the escrow ATA.
    match svm.get_account(&channel_token_account) {
        None => {}
        Some(account) => {
            assert!(
                account.data.is_empty() && account.lamports == 0,
                "Closed escrow ATA must not retain token data or lamports"
            );
        }
    }

    println!("PASS: sealed channel distributed");
    println!("PASS: vendor received 25 test tokens");
    println!("PASS: Quoranta Treasury recovered 45 test tokens");
    println!("PASS: protocol treasury residual is zero");
    println!("PASS: escrow token account closed");

    println!("==============================================");
    println!(" QUORANTA DISTRIBUTION PASSED");
    println!("==============================================");
    println!("Final treasury:          {final_treasury_balance}");
    println!("Final vendor:            {final_vendor_balance}");
    println!("Protocol treasury:       {final_protocol_treasury_balance}");

    println!("==============================================");
    println!(" QUORANTA PAYMENT CHANNEL CPI PASSED");
    println!("==============================================");
    println!("Treasury:          {treasury}");
    println!("Agent:             {}", agent.pubkey());
    println!("Vendor:            {vendor}");
    println!("Channel:           {channel}");
    println!("Deposit:           {DEPOSIT} base units (70 test tokens, 6 decimals)");
    println!(
        "Treasury balance:  {}",
        token_balance(&svm, &treasury_token_account)
    );
    println!("Escrow account: closed and deallocated");


    // Verify treasury-authorised requestClose through the controller PDA.
    // This opens a separate disposable channel; it does not alter the first
    // channel's payout assertions above.
    let recovery_request_id = [77u8; 32];
    let recovery_salt = SALT + 100;
    let recovery_open_slot = svm.get_sysvar::<Clock>().slot;
    let recovery_salt_bytes = recovery_salt.to_le_bytes();
    let recovery_slot_bytes = recovery_open_slot.to_le_bytes();

    let (recovery_channel, _) = Pubkey::find_program_address(
        &[
            b"channel",
            treasury.as_ref(),
            vendor.as_ref(),
            mint.as_ref(),
            agent.pubkey().as_ref(),
            &recovery_salt_bytes,
            &recovery_slot_bytes,
        ],
        &PAYMENT_CHANNELS_PROGRAM_ID,
    );

    let (recovery_channel_ata, _) = Pubkey::find_program_address(
        &[
            recovery_channel.as_ref(),
            TOKEN_2022_PROGRAM_ID.as_ref(),
            mint.as_ref(),
        ],
        &ASSOCIATED_TOKEN_PROGRAM_ID,
    );

    let (recovery_receipt, _) = Pubkey::find_program_address(
        &[
            b"request",
            treasury.as_ref(),
            agent.pubkey().as_ref(),
            recovery_request_id.as_ref(),
        ],
        &quoranta_controller::ID,
    );

    let recovery_open_ix = build_open_ix(
        agent.pubkey(),
        treasury,
        agent_policy,
        vendor,
        vendor_policy,
        owner.pubkey(),
        recovery_receipt,
        mint,
        treasury_token_account,
        recovery_channel,
        recovery_channel_ata,
        recovery_request_id,
        10_000_000,
        recovery_salt,
        recovery_open_slot,
    );

    let recovery_signers: [&dyn Signer; 2] = [&owner, &agent];
    send_ix(&mut svm, &owner, &recovery_signers, recovery_open_ix);

    assert_eq!(
        token_balance(&svm, &recovery_channel_ata),
        10_000_000,
        "Recovery test channel must receive its exact deposit",
    );

    let treasury_balance_before_close = token_balance(&svm, &treasury_token_account);

    let request_close_ix = Instruction {
        program_id: quoranta_controller::ID,
        accounts: quoranta_controller::accounts::RequestChannelClose {
            owner: owner.pubkey(),
            treasury,
            channel: recovery_channel,
            payment_channels_program: PAYMENT_CHANNELS_PROGRAM_ID,
        }
        .to_account_metas(None),
        data: quoranta_controller::instruction::RequestChannelClose {}.data(),
    };

    let owner_signers: [&dyn Signer; 1] = [&owner];
    send_ix(&mut svm, &owner, &owner_signers, request_close_ix);

    let closed_channel_state = svm
        .get_account(&recovery_channel)
        .expect("Channel must remain allocated during the grace period");

    assert_eq!(
        closed_channel_state.data[3],
        2,
        "Expected upstream OPEN -> CLOSING transition",
    );

    assert_eq!(
        token_balance(&svm, &recovery_channel_ata),
        10_000_000,
        "requestClose must not move escrow tokens",
    );

    assert_eq!(
        token_balance(&svm, &treasury_token_account),
        treasury_balance_before_close,
        "requestClose must not change the treasury token balance",
    );

    println!("PASS: treasury owner authorised requestClose through PDA CPI");
    println!("PASS: Payment Channels transitioned OPEN -> CLOSING");
    println!("PASS: escrow remained intact during the grace period");
}
