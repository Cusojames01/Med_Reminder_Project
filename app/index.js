import { Redirect } from 'expo-router';

export default function Index() {
  // Ito ang magdadala sa user papunta sa Login screen pagkabukas ng app
  return <Redirect href="/Accounts/login" />;
}