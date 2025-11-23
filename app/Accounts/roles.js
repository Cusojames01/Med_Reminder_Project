// ChooseRole.js
import { StyleSheet, Text, View } from 'react-native';
import { Button } from 'react-native-paper';

export default function ChooseRole({ navigation }) {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>Select Your Role</Text>

      <Button
        mode="contained"
        style={styles.button}
        onPress={() => navigation.navigate("DoctorRegistrationForm", { role: "Doctor" })}
      >
        Doctor
      </Button>

      <Button
        mode="contained"
        style={styles.button}
        onPress={() => navigation.navigate("PatientRegistrationForm", { role: "Patient" })}
      >
        Patient
      </Button>

      <Button
        mode="contained"
        style={styles.button}
        onPress={() => navigation.navigate("GuardianRegistrationForm", { role: "Guardian" })}
      >
        Guardian
      </Button>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 20, backgroundColor: '#f0f4f7' },
  title: { fontSize: 28, fontWeight: 'bold', marginBottom: 40, color: '#3b5998' },
  button: { width: '80%', paddingVertical: 10, marginVertical: 10, borderRadius: 10 },
});
