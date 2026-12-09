export const vitalFields = [
  { key: 'systolic', label: 'Systolic blood pressure', unit: 'mmHg', whole: true, positive: true },
  { key: 'diastolic', label: 'Diastolic blood pressure', unit: 'mmHg', whole: true, positive: true },
  { key: 'temperature', label: 'Temperature', unit: '°C' },
  { key: 'pulse', label: 'Pulse rate', unit: 'beats/min', whole: true },
  { key: 'respiratoryRate', label: 'Respiratory rate', unit: 'breaths/min', whole: true },
  { key: 'oxygenSaturation', label: 'Oxygen saturation', unit: '%', max: 100 },
  { key: 'weight', label: 'Weight', unit: 'kg', positive: true },
  { key: 'height', label: 'Height', unit: 'cm', positive: true },
];

export function parseVitals(input) {
  const vitals = {};
  for (const { key, label, whole, positive, max } of vitalFields) {
    const raw = input[key];
    if (!raw) continue;
    const pattern = whole ? /^\d{1,7}$/ : /^\d{1,7}(?:\.\d{1,2})?$/;
    const value = Number(raw);
    if (!pattern.test(raw) || (positive && value <= 0) || (max !== undefined && value > max)) {
      return { error: 'Enter a valid number for ' + label.toLowerCase() + '.' };
    }
    vitals[key] = value;
  }
  if ((vitals.systolic === undefined) !== (vitals.diastolic === undefined)) {
    return { error: 'Record both blood pressure readings together.' };
  }
  if (vitals.systolic < vitals.diastolic) {
    return { error: 'Systolic blood pressure must be at least the diastolic reading.' };
  }
  return { vitals };
}
