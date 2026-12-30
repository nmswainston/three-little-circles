import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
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

  it('says plainly that marks taken off sync too', async () => {
    mockGetAccount.mockResolvedValue({ email: 'a@b.co', userId: 'u1' });
    render(<SyncScreen />);
    expect(await screen.findByText(/marks you take off, show up on your other phones/)).toBeTruthy();
    expect(screen.queryByText(/never removed/)).toBeNull();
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
