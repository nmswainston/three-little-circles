export default {
  expo: {
    name: 'Three Little Circles',
    slug: 'three-little-circles',
    version: '1.0.0',
    description: 'An unofficial field guide to Hidden Mickeys and other hidden details.',
    orientation: 'portrait',
    icon: './assets/icon.png',
    userInterfaceStyle: 'automatic',
    newArchEnabled: true,
    // Content and JavaScript fixes ship over the air with `eas update`, so a
    // new batch of finds does not wait on store review. The fingerprint
    // policy changes the runtime version whenever native code changes, so an
    // update only ever reaches builds that can run it.
    runtimeVersion: { policy: 'fingerprint' },
    updates: {
      url: 'https://u.expo.dev/114958f9-aa23-493a-ac7e-72772c555b21',
      // Check at launch but never wait on it: queues have poor signal, so the
      // app opens on what it has and a downloaded update applies next launch.
      checkAutomatically: 'ON_LOAD',
      fallbackToCacheTimeout: 0,
    },
    plugins: [
      [
        // Google Maps on Android needs a key in built apps (not in Expo Go).
        // iOS uses Apple Maps and needs nothing.
        'react-native-maps',
        {
          androidGoogleMapsApiKey: process.env.GOOGLE_MAPS_ANDROID_API_KEY,
        },
      ],
      [
        'expo-location',
        {
          locationWhenInUsePermission:
            'Three Little Circles uses your location to show where you are on the park map and which finds are closest.',
          // The plugin also declares "Always" location by default. The app only
          // ever asks while it is open, so leave those strings out of the
          // Info.plist rather than declare access it never requests.
          locationAlwaysAndWhenInUsePermission: false,
          locationAlwaysPermission: false,
          // Nor does it read motion activity.
          motionUsagePermission: false,
        },
      ],
      [
        'expo-image-picker',
        {
          photosPermission: 'Three Little Circles uses your photos so you can attach one to a suggested find.',
          cameraPermission: 'Three Little Circles uses the camera so you can photograph a suggested find.',
          // Photos only, never video, so no microphone permission on either platform.
          microphonePermission: false,
        },
      ],
      [
        'expo-splash-screen',
        {
          image: './assets/splash-icon.png',
          imageWidth: 200,
          resizeMode: 'contain',
          backgroundColor: '#FFF4DC',
          dark: {
            image: './assets/splash-icon-dark.png',
            backgroundColor: '#0B1D3A',
          },
        },
      ],
    ],
    ios: {
      // iPhone-only for 1.0. The layout is phone-shaped, and Apple lets an
      // update add iPad support later but never remove it. Turn this on once
      // a wide layout exists and 13-inch iPad screenshots are ready.
      supportsTablet: false,
      bundleIdentifier: 'com.nmswainston.threelittlecircles',
      infoPlist: {
        ITSAppUsesNonExemptEncryption: false,
        // Finds, badges, and settings are saved with AsyncStorage, which
        // keeps its files out of iCloud and computer backups unless this key
        // is here and false. Without it, a guest who restores or upgrades
        // their iPhone starts again from nothing. The same storage holds
        // unsent suggestion drafts and the Supabase sign-in session, which
        // for a guest signed in to Sync carries their email address and
        // sign-in tokens, so those ride in the backup too. The backup
        // belongs to the guest and is never sent to us.
        RCTAsyncStorageExcludeFromBackup: false,
      },
    },
    android: {
      package: 'com.nmswainston.threelittlecircles',
      adaptiveIcon: {
        foregroundImage: './assets/adaptive-icon.png',
        monochromeImage: './assets/adaptive-icon-monochrome.png',
        backgroundColor: '#E63946',
      },
      edgeToEdgeEnabled: true,
      predictiveBackGestureEnabled: false,
      // The Expo template asks to draw over other apps. Nothing here needs it,
      // and it shows up on the Play listing's permission list.
      blockedPermissions: ['android.permission.SYSTEM_ALERT_WINDOW'],
    },
    web: {
      favicon: './assets/favicon.png',
    },
    owner: 'nmswainston',
    extra: {
      SUPABASE_URL: process.env.SUPABASE_URL,
      SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY,
      eas: {
        projectId: '114958f9-aa23-493a-ac7e-72772c555b21',
      },
    },
  },
};
