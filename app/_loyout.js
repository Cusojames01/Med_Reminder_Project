import { Stack } from 'expo-router';

export default function Layout() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      {/* Define mo dito ang settings ng screens mo kung gusto mo */}
      <Stack.Screen name="index" />
      <Stack.Screen name="Accounts/login" />
    </Stack>
  );
}