import config from '../app.config';

// Read through a loose type so the test still compiles, and fails with a
// plain message, if a key is ever removed from the config.
const expo = config.expo as {
  ios?: { infoPlist?: Record<string, unknown> };
  android?: Record<string, unknown>;
};

describe('app config', () => {
  it("lets an iPhone backup carry a guest's progress", () => {
    // AsyncStorage keeps its files out of iCloud and computer backups unless
    // this key is present and false. Leaving it out is the same as true, and
    // a guest who restores or upgrades their phone would lose every find.
    const infoPlist = expo.ios?.infoPlist ?? {};
    expect(infoPlist).toHaveProperty('RCTAsyncStorageExcludeFromBackup');
    expect(infoPlist.RCTAsyncStorageExcludeFromBackup).toBe(false);
  });

  it('does not turn Android backups off', () => {
    // Expo allows Android's own backup unless this is set to false. The
    // privacy policy says a phone backup can include progress on both
    // platforms, so switching this off needs that page changed with it.
    expect(expo.android?.allowBackup).not.toBe(false);
  });
});
