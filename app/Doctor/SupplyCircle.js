
import { StyleSheet, Text, View } from 'react-native';
import * as Progress from 'react-native-progress';


export default function SupplyCircle({ current, total }) {
  

  const progress = total > 0 ? current / total : 0;

  // 2. Nagpapalit ng kulay base sa progress
  let progressColor = '#2ecc71'; // Green (Marami pa)
  if (progress < 0.5) {
    progressColor = '#f39c12'; // Orange (Kalahati na lang)
  }
  if (progress < 0.2) {
    progressColor = '#e74c3c'; // Red (Malapit nang maubos)
  }

  // Para 'di lumagpas, e.g., 31/30
  const displayText = current > total ? total : current;

  return (
    <View style={styles.container}>
      {/* Ito 'yung mismong Circle Progress Bar */}
      <Progress.Circle
        size={70} // Laki ng circle (pwede mong palitan)
        progress={progress} // Ang value na 0 to 1
        color={progressColor} // Ang kulay na nagbabago
        thickness={6} // Kapal ng progress line
        borderWidth={0} // Inalis ko 'yung extra border
        unfilledColor="#eee" // Kulay ng background
      />

      {/* 3. Ito 'yung text na nasa loob ng circle */}
      <View style={styles.textContainer}>
        <Text style={styles.currentText}>{displayText}</Text>
        <Text style={styles.totalText}>/ {total}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: 70, // Dapat match sa 'size'
    height: 70, // Dapat match sa 'size'
    justifyContent: 'center',
    alignItems: 'center',
  },
  textContainer: {
    // Pinapatong 'yung text sa gitna ng circle
    position: 'absolute',
    justifyContent: 'center',
    alignItems: 'center',
    flexDirection: 'row', // Para magkatabi ang "20" at "/ 30"
  
  },
  currentText: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#333',
  },
  totalText: {
    fontSize: 12,
    color: '#777',
    fontWeight: '600',
  },
});