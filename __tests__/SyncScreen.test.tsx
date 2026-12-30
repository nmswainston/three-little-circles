import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import SyncScreen from '../src/screens/SyncScreen';

const mockGoBack = jest.fn();
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ goBack: mockGoBack, navigate: jest.fn() }),
}));

const mockGetAccount = jest.fn();
const mockSendCode = jest.fn();
const mockConfirmCode = jest.fn();
const mockSyncNow = jest.fn();
const mockSignOut = jest.fn();
const mockDelete = jest.fn();
const mockConfirm = jest.fn();
const mockNotify = jest.fn();

jest.mock('../src/lib/supabase', () => ({ isSupabaseConfigured: true }));
jest.mock('../src/lib/notify', () => ({
  confirm: (...a: unknown[]) => mockConfirm(...a),
  notify: (...a: unknown[]) => mockNotify(...a),
}));
jest.mock('../src/lib/syncAccount', () => ({
  ...jest.requireActual('../src/lib/syncAccount'),
  getAccount: () => mockGetAccount(),
  sendCode: (...a: unknown[]) => mockSendCode(...a),
  confirmCode: (...a: unknown[]) => mockConfirmCode(...a),
  syncNow: () => mockSyncNow(),
  signOut: () => mockSignOut(),
  deleteAccount: () => mockDelete(),
}));

beforeEach(() => {
  [mockGetAccount, mockSendCode, mockConfirmCode, mockSyncNow, mockSignOut, mockDelete, mockConfirm, mockNotify].forEach((m) => m.mockReset());
  mockSyncNow.mockResolvedValue({ ok: true });
});

describe('SyncScreen', () => {
  it('walks a signed-out guest from email to code to signed in', async () => {
    mockGetAccount.mockResolvedValue(null);
    mockSendCode.mockResolvedValue({ ok: true, mode: 'link' });
    mockConfirmCode.mockResolvedValue({ ok: true, account: { email: 'a@b.co', userId: 'u1' } });
    render(<SyncScreen />);

    fireEvent.changeText(await screen.findByLabelText('Email address'), 'a@b.co');
    fireEvent.press(screen.getByText('Send code'));
    expect(await screen.findByText(/We sent a 6 digit code to a@b.co/)).toBeTruthy();
    expect(mockSendCode).toHaveBeenCalledWith('a@b.co');

    fireEvent.changeText(screen.getByLabelText('6 digit code'), '123456');
    fireEvent.press(screen.getByText('Confirm'));
    expect(await screen.findByText('a@b.co')).toBeTruthy();
    expect(mockConfirmCode).toHaveBeenCalledWith('a@b.co', '123456', 'link');
    await waitFor(() => expect(mockSyncNow).toHaveBeenCalled());
  });

  it('shows a friendly error and stays on the email step when sending fails', async () => {
    mockGetAccount.mockResolvedValue(null);
    mockSendCode.mockResolvedValue({ ok: false, message: 'Too many tries. Wait a few minutes, then try again.' });
    render(<SyncScreen />);
    fireEvent.changeText(await screen.findByLabelText('Email address'), 'a@b.co');
    fireEvent.press(screen.getByText('Send code'));
    expect(await screen.findByText(/Too many tries/)).toBeTruthy();
    expect(screen.getByText('Send code')).toBeTruthy();
  });

  it('rejects an obviously bad email without calling the server', async () => {
    mockGetAccount.mockResolvedValue(null);
    render(<SyncScreen />);
    fireEvent.changeText(await screen.findByLabelText('Email address'), 'nope');
    fireEvent.press(screen.getByText('Send code'));
    expect(await screen.findByText(/doesn't look right/)).toBeTruthy();
    expect(mockSendCode).not.toHaveBeenCalled();
  });

  it('clears the wrong-code message as soon as the guest edits the code', async () => {
    mockGetAccount.mockResolvedValue(null);
    mockSendCode.mockResolvedValue({ ok: true, mode: 'link' });
    mockConfirmCode.mockResolvedValue({ ok: false, message: "That code didn't work. Send a new one and try again." });
    render(<SyncScreen />);
    fireEvent.changeText(await screen.findByLabelText('Email address'), 'a@b.co');
    fireEvent.press(screen.getByText('Send code'));
    fireEvent.changeText(await screen.findByLabelText('6 digit code'), '000000');
    fireEvent.press(screen.getByText('Confirm'));
    expect(await screen.findByText(/That code didn't work/)).toBeTruthy();
    fireEvent.changeText(screen.getByLabelText('6 digit code'), '00000');
    expect(screen.queryByText(/That code didn't work/)).toBeNull();
  });

  // This is the one thing a guest reads before typing an email address, so it
  // has to name everything the account keeps (SyncData in src/lib/sync.ts).
  // That includes reports sent before signing in: the phone's record of them
  // goes into the synced copy, and with a new email the server keeps the same
  // id, so the rows it already holds sit under the account too.
  it('says what is saved to the account before asking for an email', async () => {
    mockGetAccount.mockResolvedValue(null);
    render(<SyncScreen />);
    const saved = await screen.findByText(
      /Sync saves your email address and a copy of your finds, badges, and "Still there\?" reports to your account online, including reports this phone has already sent\./
    );
    expect(saved).toBeTruthy();
    expect(screen.queryByText(/Only your email/)).toBeNull();
    expect(within(saved).getByRole('link', { name: 'Privacy policy' })).toBeTruthy();
  });

  it('says the first sync combines this phone with the account, and that signing out does not undo it', async () => {
    mockGetAccount.mockResolvedValue(null);
    render(<SyncScreen />);
    expect(
      await screen.findByText(/The first sync combines what is on this phone with what is in your account\. Signing out later does not undo that\./)
    ).toBeTruthy();
  });

  it('says plainly that marks taken off sync too', async () => {
    mockGetAccount.mockResolvedValue({ email: 'a@b.co', userId: 'u1' });
    render(<SyncScreen />);
    expect(await screen.findByText(/marks you take off, show up on your other phones/)).toBeTruthy();
    expect(screen.queryByText(/never removed/)).toBeNull();
  });

  it('tells a signed-in guest that reports sync too, and when syncing runs', async () => {
    mockGetAccount.mockResolvedValue({ email: 'a@b.co', userId: 'u1' });
    render(<SyncScreen />);
    expect(await screen.findByText(/when you open the app or come back to it/)).toBeTruthy();
    expect(screen.getByText(/after you mark a find or send a "Still there\?" report/)).toBeTruthy();
    expect(screen.getByText(/Badges you earn are kept, and so is a record of your reports\./)).toBeTruthy();
  });

  // The delete dialog sends the guest to the privacy policy, and it only opens
  // from the signed-in step, so the link has to be on that step as well.
  it('keeps the privacy policy within reach of a signed-in guest', async () => {
    mockGetAccount.mockResolvedValue({ email: 'a@b.co', userId: 'u1' });
    render(<SyncScreen />);
    await screen.findByText('a@b.co');
    expect(screen.getByRole('link', { name: 'Privacy policy' })).toBeTruthy();
  });

  it('shows the account, syncs on demand, and confirms before signing out or deleting', async () => {
    mockGetAccount.mockResolvedValue({ email: 'a@b.co', userId: 'u1' });
    render(<SyncScreen />);
    expect(await screen.findByText('a@b.co')).toBeTruthy();

    fireEvent.press(screen.getByText('Sync now'));
    await waitFor(() => expect(mockSyncNow).toHaveBeenCalled());

    fireEvent.press(screen.getByText('Sign out'));
    expect(mockConfirm).toHaveBeenCalledWith('Sign out?', expect.any(String), expect.any(Function), 'Sign out');
    expect(mockSignOut).not.toHaveBeenCalled();

    fireEvent.press(screen.getByText('Delete my account and synced data'));
    expect(mockConfirm).toHaveBeenLastCalledWith('Delete your account?', expect.any(String), expect.any(Function), 'Delete');
    expect(mockDelete).not.toHaveBeenCalled();
  });

  // The delete-account function removes the user, the synced copy, and the
  // report rows under that user's id. It never touches suggestions or a phone.
  it('says what deleting the account removes and what it leaves', async () => {
    mockGetAccount.mockResolvedValue({ email: 'a@b.co', userId: 'u1' });
    render(<SyncScreen />);
    await screen.findByText('a@b.co');
    fireEvent.press(screen.getByText('Delete my account and synced data'));
    const body = mockConfirm.mock.calls[0][1] as string;

    expect(body).toContain('This removes your account, your email address, the synced copy of your finds and badges');
    expect(body).toContain('the "Still there?" reports sent under your account');
    expect(body).toContain('Finds and photos you suggested are not removed');
    expect(body).toContain('the privacy policy says how to ask for that');
    expect(body).toContain('This phone and your other phones keep the finds and badges already on them');
    expect(body).toContain("This can't be undone.");
  });

  it('returns to the email step after a confirmed delete', async () => {
    mockGetAccount.mockResolvedValue({ email: 'a@b.co', userId: 'u1' });
    mockDelete.mockResolvedValue({ ok: true });
    render(<SyncScreen />);
    await screen.findByText('a@b.co');
    fireEvent.press(screen.getByText('Delete my account and synced data'));
    await mockConfirm.mock.calls[0][2]();
    expect(await screen.findByText('Send code')).toBeTruthy();
    expect(mockNotify).toHaveBeenCalledWith('Account deleted', expect.any(String));
  });
});
