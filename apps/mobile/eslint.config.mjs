import shared from '@mp/config/eslint';

export default [...shared, { ignores: ['.expo/**', 'android/**', 'ios/**', 'expo-env.d.ts'] }];
