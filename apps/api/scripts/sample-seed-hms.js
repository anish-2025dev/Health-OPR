/**
 * About six weeks of hospital history for the HMS screens (called by sample-seed-more.js
 * after the master data: wards and beds, tax rules, medicines, tests and alert ranges).
 *
 * - ~22 past admissions (3 with a transfer) and 6 patients in a bed now, each with an encounter,
 *   nursing readings, signed ward-round notes, prescriptions filled by the pharmacy, lab and
 *   radiology orders and a bill (paid, part-paid, outstanding or still open).
 * - ~25 outpatient visits of the last two weeks (from the synthetic past queue): consultation notes
 *   (a few left as drafts), prescriptions, tests and bills in every state.
 *
 * Everything goes through the real API in time order, as the role that does it in real life. The
 * API stamps "now"; afterwards the timestamps are moved to when each step happened (system updates,
 * with the append-only guards switched off inside that one transaction). Sample data only: every
 * person, case and number is fictional, and the clinical text is generic sample text, not advice.
 */
import { withSystem } from '../src/core/db.js';
import { addDays } from '../src/products/hrs/modules/hr-attendance/calc.js';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const pad = (n) => String(n).padStart(2, '0');

/** Small repeatable pseudo-random numbers (mulberry32), so every seed looks the same. */
function randomFrom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Money as paise (BigInt) and back, never floats.
const toPaise = (s) => {
  const [r, p = ''] = String(s).split('.');
  return BigInt(r) * 100n + BigInt((p + '00').slice(0, 2)) * (r.startsWith('-') ? -1n : 1n);
};
const fromPaise = (n) => `${n / 100n}.${pad(Number(n % 100n))}`;

// New fictional patients: [name, date of birth, gender, mobile (+91 90000 00xxx demo range)].
const NEW_PATIENTS = [
  ['Vasanth Kumar', '1958-03-14', 'male', '9000000213'],
  ['Shalini Menon', '1994-08-02', 'female', '9000000214'],
  ['Prakash Hegde', '1966-05-27', 'male', '9000000215'],
  ['Kamala Devi', '1952-10-09', 'female', '9000000216'],
  ['Naveen Reddy', '1982-01-18', 'male', '9000000217'],
  ['Pallavi Kapoor', '1992-06-24', 'female', '9000000218'],
  ['Mohan Saxena', '1949-12-01', 'male', '9000000219'],
  ['Revathi Subramanian', '1975-04-11', 'female', '9000000220'],
  ['Dinesh Yadav', '1970-09-30', 'male', '9000000221'],
  ['Geeta Pandey', '1956-02-21', 'female', '9000000222'],
  ['Sanjay Malhotra', '1963-07-15', 'male', '9000000223'],
  ['Irfan Qadri', '1988-11-05', 'male', '9000000224'],
  ['Nandini Shenoy', '2001-03-19', 'female', '9000000225'],
  ['Bhaskar Gowda', '1961-08-08', 'male', '9000000226'],
  ['Anil Thakur', '1978-05-02', 'male', '9000000227'],
  ['Sneha Bhosale', '1996-12-12', 'female', '9000000228'],
  ['Farida Begum', '1968-01-26', 'female', '9000000229'],
];

const rx = (name, dose, frequency, duration, quantity, instructions = null) => ({
  name,
  dose,
  frequency,
  duration,
  quantity,
  instructions,
});

/**
 * Sample cases (fictional, generic wording). labs: [code, abnormal?]; meds: prescription lines;
 * procedures: [description, price]; profile: how the nursing readings move.
 */
const CASES = {
  fever: {
    complaint: 'Fever with body ache and poor oral intake',
    history: 'Fever for four days, not settling with tablets at home. No breathlessness.',
    exam: 'Febrile and mildly dehydrated. Chest clear.',
    assessment: 'Acute febrile illness with dehydration',
    icd: 'R50.9',
    plan: 'IV fluids, fever control and blood tests; review on the round.',
    labs: [['CBC'], ['MALARIA'], ['DENGUE-NS1']],
    meds: [
      rx('Paracetamol 500 mg', '1 tablet', 'every 6 hours if fever', '5 days', 15, 'after food'),
      rx('Pantoprazole 40 mg', '1 tablet', 'once daily before breakfast', '5 days', 5),
    ],
    procedures: [['IV fluids and infusion set', '850']],
    profile: 'febrile',
  },
  delivery: {
    complaint: 'Labour pains, term pregnancy',
    history: 'Regular antenatal visits. Pains since early morning.',
    exam: 'Vitals stable. Labour progressing.',
    assessment: 'Term pregnancy in labour',
    icd: 'O80',
    plan: 'Monitor labour; normal delivery planned. Mother and baby care after delivery.',
    labs: [['CBC'], ['URINE-RE']],
    meds: [
      rx('Ferrous sulphate 200 mg', '1 tablet', 'once daily after lunch', '30 days', 30),
      rx('Calcium carbonate 500 mg', '1 tablet', 'twice daily', '15 days', 30),
    ],
    procedures: [['Normal delivery package', '18000']],
    profile: 'stable',
  },
  caesarean: {
    complaint: 'Term pregnancy, planned caesarean section',
    history: 'Previous caesarean. Admitted for planned surgery.',
    exam: 'Vitals stable. Fit for surgery.',
    assessment: 'Term pregnancy, previous caesarean',
    icd: 'O82',
    plan: 'Caesarean section today; wound care and early walking after surgery.',
    labs: [['CBC'], ['KFT']],
    meds: [
      rx('Cefixime 200 mg', '1 tablet', 'twice daily', '5 days', 10),
      rx('Aceclofenac 100 mg', '1 tablet', 'twice daily after food', '3 days', 6),
      rx('Ferrous sulphate 200 mg', '1 tablet', 'once daily after lunch', '30 days', 30),
    ],
    procedures: [
      ['Caesarean section package', '45000'],
      ['Operation theatre charges', '12000'],
    ],
    profile: 'postop',
  },
  chestpain: {
    complaint: 'Chest discomfort since the morning',
    history: 'Discomfort on walking, eased with rest. Known high blood pressure.',
    exam: 'Comfortable at rest. Heart sounds normal.',
    assessment: 'Chest pain under evaluation',
    icd: 'R07.4',
    plan: 'Cardiac monitoring, tests and review by the physician.',
    labs: [['CBC'], ['LIPID', true], ['KFT'], ['XR-CHEST']],
    meds: [
      rx('Aspirin 75 mg', '1 tablet', 'once daily after lunch', '30 days', 30),
      rx('Clopidogrel 75 mg', '1 tablet', 'once daily', '30 days', 30),
      rx('Pantoprazole 40 mg', '1 tablet', 'once daily before breakfast', '10 days', 10),
    ],
    procedures: [['ECG and cardiac monitoring', '1200']],
    profile: 'cardiac',
  },
  gastro: {
    complaint: 'Loose stools and vomiting since yesterday',
    history: 'Unable to keep fluids down. Passing less urine.',
    exam: 'Moderately dehydrated, abdomen soft.',
    assessment: 'Acute gastroenteritis with dehydration',
    icd: 'A09',
    plan: 'IV fluids, anti-sickness medicine, oral fluids once vomiting settles.',
    labs: [['CBC'], ['KFT']],
    meds: [
      rx('Ondansetron 4 mg', '1 tablet', 'every 8 hours if vomiting', '3 days', 6),
      rx('Domperidone 10 mg', '1 tablet', 'before meals', '3 days', 6),
    ],
    procedures: [['IV fluids and infusion set', '850']],
    profile: 'paeds',
  },
  hip: {
    complaint: 'Fall at home, unable to stand',
    history: 'Slipped in the bathroom. Pain in the right hip since.',
    exam: 'Right leg shortened and turned out. Distal pulses present.',
    assessment: 'Fracture neck of femur (right)',
    icd: 'S72.0',
    plan: 'Surgical fixation; pain relief, physiotherapy after surgery.',
    labs: [['CBC'], ['KFT'], ['XR-CHEST']],
    meds: [
      rx('Aceclofenac 100 mg', '1 tablet', 'twice daily after food', '7 days', 14),
      rx('Calcium carbonate 500 mg', '1 tablet', 'twice daily', '15 days', 30),
    ],
    procedures: [
      ['Hip fracture fixation (surgery)', '65000'],
      ['Operation theatre charges', '12000'],
      ['Physiotherapy session', '600'],
    ],
    profile: 'postop',
  },
  dengue: {
    complaint: 'High fever with body ache and rash',
    history: 'Fever for three days. Others in the building have similar fever.',
    exam: 'Febrile, faint rash on the arms. No bleeding.',
    assessment: 'Dengue fever, platelet monitoring',
    icd: 'A90',
    plan: 'Fluids, fever control, daily blood counts.',
    labs: [['DENGUE-NS1', true], ['CBC', true], ['LFT']],
    meds: [
      rx('Paracetamol 500 mg', '1 tablet', 'every 6 hours if fever', '5 days', 15, 'after food'),
    ],
    procedures: [['IV fluids and infusion set', '850']],
    profile: 'febrile',
  },
  diabetes: {
    complaint: 'Very high sugar readings at home, tiredness',
    history: 'Known diabetes for ten years. Missed tablets for two weeks.',
    exam: 'Alert, mildly dehydrated.',
    assessment: 'Uncontrolled type 2 diabetes',
    icd: 'E11.65',
    plan: 'Sugar charting, diet advice and tablets adjusted before discharge.',
    labs: [['FBS', true], ['PPBS', true], ['HBA1C', true], ['KFT']],
    meds: [
      rx('Glimepiride 1 mg', '1 tablet', 'once daily before breakfast', '30 days', 30),
      rx('Metformin 500 mg', '1 tablet', 'twice daily with meals', '10 days', 20),
    ],
    procedures: [['Diabetes education session', '500']],
    profile: 'diabetic',
  },
  asthma: {
    complaint: 'Wheezing and cough since the night',
    history: 'Known asthma. Ran out of the inhaler.',
    exam: 'Wheeze on both sides of the chest.',
    assessment: 'Acute asthma attack',
    icd: 'J45.9',
    plan: 'Nebulisation, steroid tablets for a short course, inhaler technique.',
    labs: [['CBC'], ['XR-CHEST']],
    meds: [
      rx('Salbutamol nebules', '1 respule', 'every 6 hours', '3 days', 12, 'by nebuliser'),
      rx('Prednisolone 10 mg', '1 tablet', 'once daily after breakfast', '5 days', 5),
      rx('Montelukast 10 mg', '1 tablet', 'once at night', '14 days', 14),
    ],
    procedures: [['Nebulisation (per session)', '250']],
    profile: 'resp',
  },
  knee: {
    complaint: 'Knee injury while playing',
    history: 'Twisted the left knee. Swelling since.',
    exam: 'Swollen left knee, painful to bend.',
    assessment: 'Ligament injury of the left knee',
    icd: 'S83.5',
    plan: 'Arthroscopic repair; physiotherapy after surgery.',
    labs: [['CBC'], ['XR-KNEE']],
    meds: [
      rx('Aceclofenac 100 mg', '1 tablet', 'twice daily after food', '7 days', 14),
      rx('Pantoprazole 40 mg', '1 tablet', 'once daily before breakfast', '7 days', 7),
    ],
    procedures: [
      ['Knee arthroscopy (surgery)', '38000'],
      ['Physiotherapy session', '600'],
    ],
    profile: 'postop',
  },
  pneumonia: {
    complaint: 'Fever and cough with phlegm for five days',
    history: 'Breathless on walking since yesterday.',
    exam: 'Crackles at the right lung base.',
    assessment: 'Community-acquired pneumonia',
    icd: 'J18.9',
    plan: 'Antibiotics, oxygen if needed, chest X-ray.',
    labs: [
      ['CBC', true],
      ['CRP', true],
      ['XR-CHEST', true],
    ],
    meds: [
      rx('Cefixime 200 mg', '1 tablet', 'twice daily', '7 days', 14),
      rx('Paracetamol 500 mg', '1 tablet', 'every 6 hours if fever', '5 days', 15),
    ],
    procedures: [['Oxygen therapy (per day)', '900']],
    profile: 'resp',
  },
  vomiting: {
    complaint: 'Repeated vomiting and upper abdominal pain',
    history: 'Started after a wedding meal. No blood in vomit.',
    exam: 'Mild tenderness in the upper abdomen.',
    assessment: 'Acute gastritis',
    icd: 'K29.1',
    plan: 'IV fluids and acid-reducing medicine; ultrasound abdomen.',
    labs: [['KFT'], ['USG-ABD']],
    meds: [
      rx('Ondansetron 4 mg', '1 tablet', 'every 8 hours if vomiting', '3 days', 6),
      rx('Pantoprazole 40 mg', '1 tablet', 'once daily before breakfast', '14 days', 14),
    ],
    procedures: [['IV fluids and infusion set', '850']],
    profile: 'stable',
  },
  hysterectomy: {
    complaint: 'Heavy periods for a year, planned surgery',
    history: 'Fibroids on earlier scans. Admitted for planned surgery.',
    exam: 'Pale. Vitals stable.',
    assessment: 'Fibroid uterus',
    icd: 'D25.9',
    plan: 'Hysterectomy; wound care and early walking.',
    labs: [
      ['CBC', true],
      ['USG-ABD', true],
    ],
    meds: [
      rx('Cefixime 200 mg', '1 tablet', 'twice daily', '5 days', 10),
      rx('Aceclofenac 100 mg', '1 tablet', 'twice daily after food', '5 days', 10),
      rx('Ferrous sulphate 200 mg', '1 tablet', 'once daily after lunch', '30 days', 30),
    ],
    procedures: [
      ['Hysterectomy (surgery)', '55000'],
      ['Operation theatre charges', '12000'],
    ],
    profile: 'postop',
  },
  uti: {
    complaint: 'Burning urine and fever',
    history: 'Symptoms for three days. Confused since last night, per family.',
    exam: 'Febrile, tender lower abdomen.',
    assessment: 'Urinary tract infection',
    icd: 'N39.0',
    plan: 'Antibiotics, fluids, urine test.',
    labs: [['URINE-RE', true], ['CBC'], ['KFT']],
    meds: [rx('Cefixime 200 mg', '1 tablet', 'twice daily', '7 days', 14)],
    procedures: [],
    profile: 'febrile',
  },
  bronchiolitis: {
    complaint: 'Fast breathing and cough in a small child',
    history: 'Cold for three days, now breathing fast. Feeding less.',
    exam: 'Mild chest indrawing. Wheeze on both sides.',
    assessment: 'Bronchiolitis',
    icd: 'J21.9',
    plan: 'Oxygen if saturation drops, nebulisation, feeding support.',
    labs: [['CBC'], ['XR-CHEST']],
    meds: [rx('Salbutamol nebules', '1 respule', 'every 8 hours', '3 days', 9, 'by nebuliser')],
    procedures: [['Nebulisation (per session)', '250']],
    profile: 'paeds',
  },
  giddiness: {
    complaint: 'Giddiness and weakness of the left hand',
    history: 'Sudden onset this morning, improving by arrival. High blood pressure for years.',
    exam: 'Blood pressure raised. Grip slightly weak on the left.',
    assessment: 'Giddiness with weakness, under observation',
    icd: 'R42',
    plan: 'CT head, blood pressure control and observation in the ICU.',
    labs: [['CT-HEAD'], ['LIPID', true], ['FBS'], ['CBC']],
    meds: [
      rx('Aspirin 75 mg', '1 tablet', 'once daily after lunch', '30 days', 30),
      rx('Losartan 50 mg', '1 tablet', 'once daily', '30 days', 30),
    ],
    procedures: [['Cardiac monitoring (per day)', '1500']],
    profile: 'hypertensive',
  },
  viral: {
    complaint: 'Fever with sore throat and body ache',
    history: 'Fever for three days. Family members had a cold last week.',
    exam: 'Throat red. Chest clear.',
    assessment: 'Viral fever',
    icd: 'B34.9',
    plan: 'Fever control and fluids; Widal test.',
    labs: [['CBC'], ['WIDAL']],
    meds: [
      rx('Paracetamol 500 mg', '1 tablet', 'every 6 hours if fever', '5 days', 15),
      rx('Levocetirizine 5 mg', '1 tablet', 'once at night', '5 days', 5),
    ],
    procedures: [],
    profile: 'febrile',
  },
  stone: {
    complaint: 'Severe pain in the right loin',
    history: 'Pain spreading to the groin since the night, with vomiting.',
    exam: 'Tender right loin. Abdomen soft.',
    assessment: 'Right kidney stone',
    icd: 'N20.0',
    plan: 'Pain relief, fluids, ultrasound; urology review if not settling.',
    labs: [['URINE-RE', true], ['KFT'], ['USG-ABD', true]],
    meds: [
      rx('Aceclofenac 100 mg', '1 tablet', 'twice daily after food', '5 days', 10),
      rx('Ondansetron 4 mg', '1 tablet', 'every 8 hours if vomiting', '2 days', 4),
    ],
    procedures: [['IV analgesia and observation', '1200']],
    profile: 'stable',
  },
  foodpoisoning: {
    complaint: 'Vomiting and loose stools after eating out',
    history: 'Several episodes since the evening. No blood.',
    exam: 'Dehydrated, abdomen soft.',
    assessment: 'Food poisoning',
    icd: 'A05.9',
    plan: 'IV fluids, anti-sickness medicine, light diet.',
    labs: [['CBC'], ['KFT']],
    meds: [
      rx('Ondansetron 4 mg', '1 tablet', 'every 8 hours if vomiting', '3 days', 6),
      rx('Metronidazole 400 mg', '1 tablet', 'three times daily', '5 days', 15),
    ],
    procedures: [['IV fluids and infusion set', '850']],
    profile: 'stable',
  },
  backpain: {
    complaint: 'Low back pain going down the left leg',
    history: 'Pain after lifting a heavy box a week ago.',
    exam: 'Painful straight-leg raise on the left.',
    assessment: 'Lumbar disc prolapse, conservative care',
    icd: 'M51.2',
    plan: 'MRI spine, pain relief, physiotherapy and bed rest.',
    labs: [['MRI-LS', true], ['CBC']],
    meds: [
      rx('Aceclofenac 100 mg', '1 tablet', 'twice daily after food', '7 days', 14),
      rx('Calcium carbonate 500 mg', '1 tablet', 'twice daily', '15 days', 30),
    ],
    procedures: [['Physiotherapy session', '600']],
    profile: 'stable',
  },
  typhoid: {
    complaint: 'Fever for a week with headache',
    history: 'Step-ladder fever, poor appetite.',
    exam: 'Febrile, coated tongue, abdomen soft.',
    assessment: 'Enteric fever (suspected)',
    icd: 'A01.0',
    plan: 'Antibiotics, fluids, Widal and liver tests.',
    labs: [['WIDAL', true], ['CBC'], ['LFT', true]],
    meds: [
      rx('Cefixime 200 mg', '1 tablet', 'twice daily', '10 days', 20),
      rx('Paracetamol 500 mg', '1 tablet', 'every 6 hours if fever', '5 days', 15),
    ],
    procedures: [['IV fluids and infusion set', '850']],
    profile: 'febrile',
  },
  labour: {
    complaint: 'Term pregnancy, early labour pains',
    history: 'Regular antenatal care. Pains every 20 minutes.',
    exam: 'Vitals stable. Early labour.',
    assessment: 'Term pregnancy, early labour',
    icd: 'O80',
    plan: 'Observe in the maternity ward; monitor labour.',
    labs: [['CBC'], ['URINE-RE']],
    meds: [rx('Ferrous sulphate 200 mg', '1 tablet', 'once daily after lunch', '30 days', 30)],
    procedures: [],
    profile: 'stable',
  },
  breathless: {
    complaint: 'Breathlessness getting worse over two days',
    history: 'Smoker for many years. Cough with phlegm.',
    exam: 'Breathless at rest, wheeze on both sides.',
    assessment: 'Chest infection with wheeze',
    icd: 'J44.1',
    plan: 'Oxygen, nebulisation, steroids and antibiotics; step down when stable.',
    labs: [['XR-CHEST', true], ['CBC', true], ['KFT']],
    meds: [
      rx('Salbutamol nebules', '1 respule', 'every 6 hours', '5 days', 20, 'by nebuliser'),
      rx('Prednisolone 10 mg', '1 tablet', 'once daily after breakfast', '5 days', 5),
      rx('Doxycycline 100 mg', '1 capsule', 'twice daily', '5 days', 10),
    ],
    procedures: [['Oxygen therapy (per day)', '900']],
    profile: 'resp',
  },
};

/** Outpatient cases per doctor (fictional, generic). */
const OPD_CASES = {
  A: [
    {
      complaint: 'Cough and cold for four days',
      assessment: 'Upper respiratory infection',
      icd: 'J06.9',
      plan: 'Steam, fluids, review if fever.',
      meds: [rx('Levocetirizine 5 mg', '1 tablet', 'once at night', '5 days', 5)],
    },
    {
      complaint: 'Blood pressure follow-up',
      assessment: 'Hypertension, control fair',
      icd: 'I10',
      plan: 'Continue tablets, salt restriction, recheck in a month.',
      meds: [rx('Losartan 50 mg', '1 tablet', 'once daily', '30 days', 30)],
      labs: [['LIPID'], ['KFT']],
    },
    {
      complaint: 'Diabetes follow-up',
      assessment: 'Type 2 diabetes',
      icd: 'E11.9',
      plan: 'Diet advice; tablets continued.',
      meds: [rx('Glimepiride 1 mg', '1 tablet', 'once daily before breakfast', '30 days', 30)],
      labs: [
        ['FBS', true],
        ['HBA1C', true],
      ],
    },
    {
      complaint: 'Burning in the upper abdomen after meals',
      assessment: 'Acid reflux',
      icd: 'K21.9',
      plan: 'Small meals, avoid late dinners.',
      meds: [
        rx('Pantoprazole 40 mg', '1 tablet', 'once daily before breakfast', '14 days', 14),
        rx('Domperidone 10 mg', '1 tablet', 'before meals', '7 days', 21),
      ],
    },
    {
      complaint: 'Tiredness and weight gain',
      assessment: 'Thyroid check',
      icd: 'R53.8',
      plan: 'Thyroid tests; review with the report.',
      labs: [['TFT', true]],
      meds: [rx('Levothyroxine 50 mcg', '1 tablet', 'once daily empty stomach', '30 days', 30)],
    },
    {
      complaint: 'Sneezing and itchy eyes',
      assessment: 'Allergic rhinitis',
      icd: 'J30.4',
      plan: 'Avoid dust; tablets at night.',
      meds: [
        rx('Montelukast 10 mg', '1 tablet', 'once at night', '14 days', 14),
        rx('Levocetirizine 5 mg', '1 tablet', 'once at night', '14 days', 14),
      ],
    },
  ],
  B: [
    {
      complaint: 'Fever since yesterday in a child',
      assessment: 'Viral fever',
      icd: 'B34.9',
      plan: 'Fever medicine by weight, fluids; review in two days.',
      meds: [rx('Paracetamol 500 mg', 'half tablet', 'every 6 hours if fever', '3 days', 6)],
      labs: [['CBC']],
    },
    {
      complaint: 'Cough and runny nose',
      assessment: 'Common cold',
      icd: 'J00',
      plan: 'Saline drops, steam; no antibiotics needed.',
    },
    {
      complaint: 'Growth and vaccination check',
      assessment: 'Healthy child',
      plan: 'Next vaccines as per schedule.',
    },
  ],
  C: [
    {
      complaint: 'Antenatal check, 28 weeks',
      assessment: 'Normal pregnancy',
      icd: 'Z34.9',
      plan: 'Iron and calcium; scan as scheduled.',
      meds: [
        rx('Ferrous sulphate 200 mg', '1 tablet', 'once daily after lunch', '30 days', 30),
        rx('Calcium carbonate 500 mg', '1 tablet', 'twice daily', '15 days', 30),
      ],
      labs: [['CBC'], ['URINE-RE']],
    },
    {
      complaint: 'Irregular periods',
      assessment: 'Menstrual irregularity',
      icd: 'N92.6',
      plan: 'Ultrasound pelvis; review with the report.',
      labs: [['USG-ABD']],
    },
    {
      complaint: 'Tiredness, pale',
      assessment: 'Anaemia',
      icd: 'D64.9',
      plan: 'Iron tablets; repeat blood count in a month.',
      meds: [rx('Ferrous sulphate 200 mg', '1 tablet', 'once daily after lunch', '30 days', 30)],
      labs: [['CBC', true]],
    },
  ],
  D: [
    {
      complaint: 'Low back pain for a week',
      assessment: 'Mechanical back pain',
      icd: 'M54.5',
      plan: 'Posture advice, exercises, pain relief.',
      meds: [rx('Aceclofenac 100 mg', '1 tablet', 'twice daily after food', '5 days', 10)],
    },
    {
      complaint: 'Knee pain on climbing stairs',
      assessment: 'Early osteoarthritis of the knee',
      icd: 'M17.9',
      plan: 'X-ray knee; weight loss and exercises.',
      meds: [rx('Calcium carbonate 500 mg', '1 tablet', 'twice daily', '15 days', 30)],
      labs: [['XR-KNEE', true]],
    },
    {
      complaint: 'Aches in the legs, low energy',
      assessment: 'Possible vitamin D deficiency',
      icd: 'E55.9',
      plan: 'Vitamin D test; sunlight exposure.',
      labs: [['VITD', true]],
    },
  ],
};

/** Typed radiology reports (sample wording): [normal findings, impression] and the abnormal ones. */
const REPORTS = {
  'XR-CHEST': [
    [
      'Lung fields clear. No consolidation or effusion. Heart size normal.',
      'No active disease in the chest.',
    ],
    [
      'Patchy opacity in the right lower zone. No effusion. Heart size normal.',
      'Right lower zone consolidation.',
    ],
  ],
  'XR-KNEE': [
    ['Joint spaces maintained. No fracture.', 'Normal knee X-ray.'],
    [
      'Reduced medial joint space with small bony spurs. No fracture.',
      'Early degenerative change of the knee.',
    ],
  ],
  'USG-ABD': [
    [
      'Liver, gall bladder, pancreas, spleen and both kidneys normal. No free fluid.',
      'Normal ultrasound of the abdomen.',
    ],
    [
      'Bulky uterus with a 4 cm fibroid; right kidney shows a 6 mm stone without blockage.',
      'Findings as described; clinical correlation advised.',
    ],
  ],
  'CT-HEAD': [
    ['No bleed, no mass effect. Ventricles normal.', 'Normal plain CT of the head.'],
    ['Small old lacunar changes. No bleed.', 'No acute finding.'],
  ],
  'MRI-LS': [
    ['Discs and canal normal.', 'Normal MRI of the lumbar spine.'],
    [
      'L4-L5 disc bulge pressing on the left nerve root. Canal adequate.',
      'L4-L5 disc prolapse (left).',
    ],
  ],
};

// Parameters that are abnormal when low (the others when high).
const LOW_IS_ABNORMAL = new Set([
  'Haemoglobin',
  'Platelet count',
  'HDL cholesterol',
  'Albumin',
  '25-OH vitamin D',
]);

const TEXT_ABNORMAL = {
  'NS1 antigen': 'Positive',
  'P. falciparum': 'Positive',
  'S. Typhi O': '1:160',
  'S. Typhi H': '1:320',
  Protein: '1+',
  Sugar: 'Nil',
};

export async function seedHmsHistory({
  call,
  as,
  db,
  org,
  today,
  doctors,
  patients: P,
  medIds,
  labTests,
}) {
  const NOW = Date.now();
  // CI runs the seed with the JS clock moved forward (tests/helpers/shift-clock.mjs) while the
  // database clock is not. Discharges and transfers are stamped with the database's now(), which
  // must not be earlier than the (JS-time) admission, so for those two calls the stay briefly
  // starts before the database's now() and gets its real times right after.
  const dbNow = await withSystem(db, async (trx) => (await trx.raw('SELECT now() AS t')).rows[0].t);
  const skewed = NOW - new Date(dbNow).getTime() > MIN;
  const beforeDbNow = async (admissionId, encounterId) => {
    if (!skewed) return;
    await withSystem(db, async (trx) => {
      const early = trx.raw("now() - interval '60 days'");
      await trx('ipd_admissions')
        .where({ organization_id: org, id: admissionId })
        .update({ admitted_at: early, bed_assigned_at: early });
      await trx('encounters')
        .where({ organization_id: org, id: encounterId })
        .update({ started_at: early });
    });
  };
  const rand = randomFrom(20261206);
  const branchId = doctors.A.branch.id;
  const DOC = { A: 'doctor', B: 'doctor2', C: 'doctor3', D: 'doctor4' };
  const FEE = { A: '500', B: '600', C: '700', D: '700' };
  // Branch-local (IST) times: `at(3, 10, 30)` is 10:30 three days ago.
  const at = (daysAgo, hh, mm = 0) =>
    Date.parse(`${addDays(today, -daysAgo)}T${pad(hh)}:${pad(mm)}:00+05:30`);
  const dateOf = (t) => new Date(t + 5.5 * HOUR).toISOString().slice(0, 10);
  const iso = (t) => new Date(t).toISOString();
  const LATEST = NOW - 3 * MIN; // nothing is back-dated into the future

  // Time changes to apply at the end: [table, where, set].
  const later = [];
  const warnings = [];
  const mark = (table, where, set) => later.push([table, where, set]);
  const historyBills = [];
  let keyN = 0;
  const key = (tag) => `seed-h-${tag}-${(keyN += 1)}`;

  // ------------------------------------------------------------------ new patients
  await as('reception', async () => {
    for (const [fullName, dateOfBirth, gender, phone] of NEW_PATIENTS) {
      const p = await call('POST', '/patients', {
        fullName,
        dateOfBirth,
        gender,
        phone,
        relationship: 'self',
        branchId,
        privacyNoticeAcknowledged: true,
        consents: { whatsappService: true, smsService: true, marketing: false },
        confirmNotDuplicate: true,
      });
      P[fullName] = p.id;
    }
  });

  // ------------------------------------------------------------------ beds and who is in them
  const beds = (await as('clinic', () => call('GET', '/ipd/beds?status=all'))).data;
  const existing = (await as('clinic', () => call('GET', '/ipd/admissions?status=all&limit=200')))
    .data;
  const busyBeds = new Map(); // bed id -> [[from, to]]
  const busyPatients = new Map(); // patient id -> [[from, to]]
  const occupy = (map, id, from, to) => map.set(id, [...(map.get(id) ?? []), [from, to]]);
  const free = (map, id, from, to) =>
    !(map.get(id) ?? []).some(([s, e]) => s < to + 2 * HOUR && from < e + 2 * HOUR);
  for (const a of existing) {
    // Beds taken now by earlier sections are never used here (they are physically occupied).
    const to =
      a.status === 'admitted' ? Infinity : Date.parse(a.dischargedAt ?? a.transferredAt ?? 0);
    const from = a.status === 'admitted' ? -Infinity : Date.parse(a.admittedAt);
    occupy(busyBeds, a.bed.id, from, to);
    occupy(busyPatients, a.patient.id, Date.parse(a.admittedAt) - DAY, to + DAY);
  }
  const bedIn = (wardName, from, to) => {
    const bed = beds.find(
      (b) =>
        b.ward.name === wardName && b.status !== 'maintenance' && free(busyBeds, b.id, from, to),
    );
    if (!bed) throw new Error(`no free bed in ${wardName}`);
    occupy(busyBeds, bed.id, from, to);
    return bed;
  };

  // ------------------------------------------------------------------ events in time order
  const events = [];
  let seq = 0;
  const on = (t, run) => events.push({ t, seq: (seq += 1), run });

  /** Readings for round i at progress p (0 = admission, 1 = end of stay). */
  const wob = (i, k, amp) => Math.round(Math.sin(i * 1.7 + k) * amp);
  const t1 = (x) => (Math.round(x * 10) / 10).toFixed(1);
  const VITALS = {
    stable: (i) => ({
      temperatureC: t1(36.8 + wob(i, 1, 2) / 10),
      pulse: 80 + wob(i, 2, 6),
      respRate: 16 + wob(i, 3, 1),
      bpSystolic: 122 + wob(i, 4, 8),
      bpDiastolic: 78 + wob(i, 5, 5),
      spo2: 98 + wob(i, 6, 1) - (i % 5 === 0 ? 1 : 0),
      painScore: 2,
    }),
    febrile: (i, p) => ({
      temperatureC: t1(38.8 - 1.9 * p + wob(i, 1, 3) / 10),
      pulse: 112 - Math.round(30 * p) + wob(i, 2, 4),
      respRate: 20 - Math.round(3 * p) + wob(i, 3, 1),
      bpSystolic: 116 + wob(i, 4, 6),
      bpDiastolic: 74 + wob(i, 5, 4),
      spo2: 96 + wob(i, 6, 1),
      painScore: Math.max(0, 4 - Math.round(4 * p)),
      ...(i === 0 ? { note: 'Febrile on arrival; doctor informed' } : {}),
    }),
    cardiac: (i, p) => ({
      temperatureC: t1(36.9 + wob(i, 1, 1) / 10),
      pulse: 96 - Math.round(16 * p) + wob(i, 2, 4),
      respRate: 18 + wob(i, 3, 1),
      bpSystolic: 154 - Math.round(24 * p) + wob(i, 4, 5),
      bpDiastolic: 94 - Math.round(12 * p) + wob(i, 5, 3),
      spo2: 96 + wob(i, 6, 1),
      painScore: Math.max(0, 5 - Math.round(5 * p)),
    }),
    hypertensive: (i, p) => ({
      temperatureC: t1(36.8 + wob(i, 1, 1) / 10),
      pulse: 88 + wob(i, 2, 5),
      respRate: 17 + wob(i, 3, 1),
      bpSystolic: 172 - Math.round(36 * p) + wob(i, 4, 5),
      bpDiastolic: 102 - Math.round(16 * p) + wob(i, 5, 3),
      spo2: 97,
      painScore: 1,
      ...(i === 0 ? { note: 'High blood pressure on arrival; duty doctor informed' } : {}),
    }),
    diabetic: (i, p) => ({
      temperatureC: t1(36.9 + wob(i, 1, 1) / 10),
      pulse: 90 + wob(i, 2, 5),
      respRate: 17 + wob(i, 3, 1),
      bpSystolic: 132 + wob(i, 4, 6),
      bpDiastolic: 84 + wob(i, 5, 4),
      spo2: 97,
      painScore: 1,
      bloodSugar: 312 - Math.round(170 * p) + wob(i, 7, 12),
      ...(i % 2 === 0 ? { intakeMl: 600, outputMl: 520 } : {}),
    }),
    postop: (i, p) => ({
      temperatureC: t1(37.4 - 0.5 * p + wob(i, 1, 2) / 10),
      pulse: 96 - Math.round(16 * p) + wob(i, 2, 4),
      respRate: 18 + wob(i, 3, 1),
      bpSystolic: 128 + wob(i, 4, 6),
      bpDiastolic: 80 + wob(i, 5, 4),
      spo2: 97 + wob(i, 6, 1),
      painScore: Math.max(1, 7 - Math.round(6 * p)),
      ...(i === 1 ? { note: 'Pain after surgery; pain relief given as charted' } : {}),
    }),
    resp: (i, p) => ({
      temperatureC: t1(37.9 - 1 * p + wob(i, 1, 2) / 10),
      pulse: 108 - Math.round(24 * p) + wob(i, 2, 4),
      respRate: 26 - Math.round(9 * p) + wob(i, 3, 1),
      bpSystolic: 126 + wob(i, 4, 6),
      bpDiastolic: 80 + wob(i, 5, 4),
      spo2: 90 + Math.round(7 * p) + wob(i, 6, 1),
      painScore: 2,
      ...(i === 0 ? { note: 'Breathless; oxygen by nasal prongs started' } : {}),
    }),
    paeds: (i, p) => ({
      temperatureC: t1(38.2 - 1.3 * p + wob(i, 1, 2) / 10),
      pulse: 124 - Math.round(20 * p) + wob(i, 2, 5),
      respRate: 28 - Math.round(6 * p) + wob(i, 3, 2),
      spo2: 95 + Math.round(3 * p),
      painScore: 1,
    }),
  };

  // ---- lab results
  const decimals = (s) => (String(s).split('.')[1] ?? '').length;
  const numberIn = (prm, abnormal) => {
    const low = LOW_IS_ABNORMAL.has(prm.name) || prm.refHigh === null;
    const lo = prm.refLow === null ? null : Number(prm.refLow);
    const hi = prm.refHigh === null ? null : Number(prm.refHigh);
    const dp = Math.max(decimals(prm.refLow ?? ''), decimals(prm.refHigh ?? ''));
    let v;
    if (abnormal) v = low ? lo * (0.55 + 0.2 * rand()) : hi * (1.15 + 0.3 * rand());
    else if (lo !== null && hi !== null) v = lo + (hi - lo) * (0.25 + 0.5 * rand());
    else if (hi !== null) v = hi * (0.55 + 0.3 * rand());
    else v = lo * (1.2 + 0.4 * rand());
    return v.toFixed(dp);
  };
  const resultBody = (test, abnormal) => {
    if (test.kind === 'radiology') {
      const [normal, odd] = REPORTS[test.code];
      const [findings, impression] = abnormal ? odd : normal;
      return { findings, impression };
    }
    return {
      values: test.parameters.map((prm, k) => {
        // Abnormal: the first parameter (or the marked text one) is out of range.
        const flag = abnormal && (k === 0 || (prm.valueType === 'text' && TEXT_ABNORMAL[prm.name]));
        if (prm.valueType === 'text') {
          return flag && TEXT_ABNORMAL[prm.name] && TEXT_ABNORMAL[prm.name] !== 'Nil'
            ? { parameterId: prm.id, value: TEXT_ABNORMAL[prm.name], abnormal: true }
            : { parameterId: prm.id, value: prm.refText ?? 'Normal' };
        }
        return { parameterId: prm.id, value: numberIn(prm, Boolean(flag)) };
      }),
    };
  };

  /**
   * One test order at time t, then the lab steps that have happened by now: collected, started,
   * result entered and released hours later (radiology has no sample).
   */
  let techTurn = 0;
  const orderTest = (ep, t, [code, marked = false], orderer, priority = 'routine') => {
    // About half of the tests a case marks come back abnormal (~15 % of all results).
    const abnormal = marked && rand() < 0.45;
    on(t, async () => {
      const test = labTests[code];
      if (!test) return;
      const where = ep.admissionId
        ? { admissionId: ep.admissionId }
        : { encounterId: ep.encounterId };
      const placed = await as(orderer, () =>
        call(
          'POST',
          '/lab/orders',
          { patientId: ep.patientId, ...where, testIds: [test.id], priority },
          { 'Idempotency-Key': key('lab') },
        ),
      );
      const o = placed.data[0];
      const tech = (techTurn += 1) % 2 ? 'lab' : 'lab2';
      const urgent = priority === 'urgent' ? 0.5 : 1;
      const steps = [];
      let s = t;
      if (test.kind === 'lab') steps.push(['collect', (s += (15 + rand() * 30) * MIN * urgent)]);
      steps.push(['start', (s += (30 + rand() * 60) * MIN * urgent)]);
      steps.push([
        'result',
        (s += (test.kind === 'lab' ? 90 : 60) * MIN * (1 + rand() * 3) * urgent),
      ]);
      steps.push(['release', s + (15 + rand() * 45) * MIN]);
      const times = { ordered_at: new Date(t), updated_at: new Date(t) };
      for (const [step, when] of steps) {
        if (when > LATEST) break;
        if (step === 'result') {
          await as(tech, () =>
            call('PUT', `/lab/orders/${o.id}/result`, resultBody(test, abnormal)),
          );
          times.resulted_at = new Date(when);
          mark(
            'diagnostic_results',
            { order_id: o.id },
            {
              entered_at: new Date(when),
              updated_at: new Date(when),
            },
          );
        } else {
          await as(tech, () => call('POST', `/lab/orders/${o.id}/${step}`));
          times[
            { collect: 'sample_collected_at', start: 'started_at', release: 'released_at' }[step]
          ] = new Date(when);
        }
        times.updated_at = new Date(when);
      }
      mark('diagnostic_orders', { id: o.id }, times);
      mark(
        'bill_line_items',
        { source_ref: `diagnostic_order:${o.id}` },
        {
          service_date: dateOf(t),
          created_at: new Date(t),
        },
      );
      ep.orders.push({ id: o.id, t });
    });
  };

  /** A consultation note at t (from the queue token or the admission); optionally signed. */
  const writeNote = (ep, t, doc, sections, meds, sign = true) => {
    on(t, async () => {
      const source = ep.admissionId
        ? { admissionId: ep.admissionId }
        : { queueEntryId: ep.queueEntryId };
      const login = DOC[doc];
      const note = await as(login, () => call('POST', '/clinical/consultations', source));
      const items = (meds ?? []).map((m) => ({
        medicineName: m.name,
        inventoryItemId: medIds[m.name.replace(/ \d.*$/, '')] ?? null,
        dose: m.dose,
        frequency: m.frequency,
        duration: m.duration,
        route: m.name.includes('nebules') ? 'inhalation' : 'oral',
        instructions: m.instructions,
        quantity: m.quantity,
      }));
      await as(login, () =>
        call('PUT', `/clinical/notes/${note.id}`, {
          ...sections,
          ...(items.length ? { prescription: { items } } : {}),
        }),
      );
      const done = t + (8 + Math.floor(rand() * 10)) * MIN;
      let view = null;
      if (sign) view = await as(login, () => call('POST', `/clinical/notes/${note.id}/sign`, {}));
      mark(
        'clinical_notes',
        { id: note.id },
        {
          created_at: new Date(t),
          updated_at: new Date(done),
          ...(sign ? { signed_at: new Date(done) } : {}),
        },
      );
      if (items.length) {
        mark(
          'prescriptions',
          { note_id: note.id },
          {
            created_at: new Date(t + 4 * MIN),
            updated_at: new Date(done),
            ...(sign ? { signed_at: new Date(done) } : {}),
          },
        );
        later.push(['prescription_items_of_note', { note_id: note.id }, new Date(t + 4 * MIN)]);
      }
      if (!ep.admissionId && !ep.encounterId) {
        ep.encounterId = note.encounter.id;
        mark(
          'encounters',
          { id: note.encounter.id },
          {
            started_at: new Date(t),
            created_at: new Date(t),
          },
        );
      }
      ep.notes.push({ id: note.id, view, done });
    });
  };

  /** The pharmacy fills the signed prescription of the latest note (all lines with stock). */
  let pharmacistTurn = 0;
  const fill = (ep, t) => {
    on(t, async () => {
      const view = ep.notes.at(-1)?.view;
      // The first two lines with stock (the patient has the rest at home).
      const lines = (view?.prescription?.items ?? []).filter((l) => l.inventoryItem).slice(0, 2);
      for (const line of lines) {
        const pharmacist = (pharmacistTurn += 1) % 3 ? 'pharmacy' : 'pharmacy2';
        const d = await as(pharmacist, () =>
          call(
            'POST',
            '/pharmacy/dispenses',
            {
              patientId: ep.patientId,
              itemId: line.inventoryItem.id,
              quantity: line.quantity ?? 1,
              prescriptionItemId: line.id,
            },
            { 'Idempotency-Key': key('rx') },
          ),
        );
        mark('pharmacy_dispenses', { id: d.id }, { dispensed_at: new Date(t) });
        mark('inventory_movements', { dispense_id: d.id }, { created_at: new Date(t) });
        mark(
          'bill_line_items',
          { source_ref: `pharmacy_dispense:${d.id}` },
          {
            service_date: dateOf(t),
            created_at: new Date(t),
          },
        );
        t += 2 * MIN;
      }
    });
  };

  const openBill = (ep, t, body) => {
    on(t, async () => {
      const bill = await as('reception', () => call('POST', '/billing/bills', body()));
      ep.billId = bill.id;
      historyBills.push(bill.id);
      mark('patient_bills', { id: bill.id }, { created_at: new Date(t), updated_at: new Date(t) });
    });
  };
  const addLines = (ep, t, lines) => {
    on(t, async () => {
      await as('reception', async () => {
        for (const l of lines()) await call('POST', `/billing/bills/${ep.billId}/lines`, l);
      });
    });
  };
  /** Finalize (or cancel) at t, then the payments: [[time, share of the total, method]]. */
  let payN = 0;
  const settle = (ep, t, state, payments = []) => {
    on(t, async () => {
      if (state === 'cancelled') {
        await as('reception', () =>
          call('POST', `/billing/bills/${ep.billId}/cancel`, {
            reason: 'Consultation fee waived by the clinic manager',
          }),
        );
        mark(
          'patient_bills',
          { id: ep.billId },
          {
            cancelled_at: new Date(t),
            updated_at: new Date(t),
          },
        );
        return;
      }
      const bill = await as('reception', () =>
        call('POST', `/billing/bills/${ep.billId}/finalize`),
      );
      ep.total = toPaise(bill.totalAmount ?? bill.bill?.totalAmount);
      mark(
        'patient_bills',
        { id: ep.billId },
        {
          finalized_at: new Date(t),
          updated_at: new Date(t),
        },
      );
    });
    let paid = 0n;
    for (const [when, share, method] of payments) {
      if (when > LATEST) continue;
      on(when, async () => {
        if (!ep.total || ep.total <= 0n) return;
        let amount =
          share >= 1 ? ep.total - paid : (ep.total * BigInt(Math.round(share * 100))) / 100n;
        amount = share >= 1 ? amount : (amount / 100n) * 100n; // round part payments to rupees
        if (amount <= 0n) return;
        paid += amount;
        const k = key('pay');
        payN += 1;
        await as(payN % 2 ? 'reception' : 'reception2', () =>
          call(
            'POST',
            `/billing/bills/${ep.billId}/payments`,
            {
              amount: fromPaise(amount),
              method,
              reference:
                method === 'card'
                  ? `CARD-${4000 + ((payN * 373) % 5999)}`
                  : method === 'upi'
                    ? `UPI-${50_000_000 + payN * 7_919_311}`.slice(0, 12)
                    : null,
            },
            { 'Idempotency-Key': k },
          ),
        );
        mark('bill_payments', { idempotency_key: k }, { received_at: new Date(when) });
        mark('patient_bills', { id: ep.billId }, { updated_at: new Date(when) });
      });
    }
  };

  // ------------------------------------------------------------------ inpatients
  // [patient, ward, doctor, admitting login, admitted days ago, hour, stay days (null = still in),
  //  discharge hour, case, transfer [after hours, ward] or null, bill: paid | part | due | settled]
  const RATE = {
    'General Ward': ['General ward bed (per day)', '1500'],
    ICU: ['ICU bed (per day)', '4500'],
    'Private Room': ['Private room (per day)', '3000'],
    'Maternity Ward': ['Maternity ward bed (per day)', '2000'],
  };
  const STAYS = [
    ['Vasanth Kumar', 'General Ward', 'A', 'clinic', 44, 11, 3, 12, 'fever', null, 'paid'],
    ['Shalini Menon', 'Maternity Ward', 'C', 'doctor3', 42, 6, 2, 11, 'delivery', null, 'paid'],
    [
      'Prakash Hegde',
      'ICU',
      'A',
      'doctor',
      40,
      21,
      5,
      12,
      'chestpain',
      [40, 'General Ward'],
      'paid',
    ],
    ['Kabir Rao', 'General Ward', 'B', 'clinic', 38, 15, 2, 17, 'gastro', null, 'paid'],
    ['Kamala Devi', 'General Ward', 'D', 'doctor4', 36, 9, 6, 13, 'hip', null, 'part'],
    ['Naveen Reddy', 'Private Room', 'A', 'clinic', 34, 19, 3, 11, 'dengue', null, 'paid'],
    [
      'Pallavi Kapoor',
      'Maternity Ward',
      'C',
      'doctor3',
      31,
      8,
      3,
      12,
      'caesarean',
      null,
      'settled',
    ],
    [
      'Sanjay Malhotra',
      'ICU',
      'A',
      'doctor',
      29,
      23,
      4,
      16,
      'diabetes',
      [30, 'General Ward'],
      'paid',
    ],
    ['Aarav Patel', 'General Ward', 'B', 'clinic', 27, 4, 2, 12, 'asthma', null, 'paid'],
    ['Dinesh Yadav', 'General Ward', 'D', 'doctor4', 25, 10, 3, 15, 'knee', null, 'due'],
    ['Geeta Pandey', 'Private Room', 'A', 'doctor', 23, 13, 4, 11, 'pneumonia', null, 'paid'],
    ['Fatima Khan', 'General Ward', 'A', 'clinic', 21, 20, 2, 12, 'vomiting', null, 'paid'],
    [
      'Revathi Subramanian',
      'Maternity Ward',
      'C',
      'doctor3',
      19,
      7,
      4,
      12,
      'hysterectomy',
      null,
      'part',
    ],
    ['Mohan Saxena', 'General Ward', 'A', 'clinic', 16, 18, 3, 11, 'uti', null, 'paid'],
    ['Zoya Ansari', 'General Ward', 'B', 'doctor2', 18, 2, 2, 12, 'bronchiolitis', null, 'paid'],
    [
      'Bhaskar Gowda',
      'ICU',
      'A',
      'doctor',
      12,
      9,
      4,
      13,
      'giddiness',
      [36, 'Private Room'],
      'settled',
    ],
    ['Irfan Qadri', 'General Ward', 'D', 'doctor4', 10, 8, 2, 16, 'knee', null, 'paid'],
    ['Priya Sharma', 'Private Room', 'A', 'clinic', 9, 22, 2, 12, 'viral', null, 'paid'],
    ['Manoj Patel', 'General Ward', 'A', 'clinic', 7, 3, 2, 14, 'stone', null, 'due'],
    ['Nandini Shenoy', 'Maternity Ward', 'C', 'doctor3', 4, 5, 2, 12, 'delivery', null, 'paid'],
    // Discharged today (a few hours ago) and on the board of yesterday.
    ['Tanvi Chopra', 'General Ward', 'A', 'clinic', 2, 21, 0, null, 'foodpoisoning', null, 'paid'],
    ['Dinesh Yadav', 'Private Room', 'D', 'doctor4', 4, 10, 0, null, 'backpain', null, 'part'],
    // In hospital now.
    [
      'Mohan Saxena',
      'ICU',
      'A',
      'doctor',
      5,
      7,
      null,
      null,
      'breathless',
      [52, 'General Ward'],
      'open',
    ],
    ['Kamala Devi', 'General Ward', 'D', 'doctor4', 4, 16, null, null, 'knee', null, 'open'],
    ['Anil Thakur', 'Private Room', 'A', 'clinic', 3, 12, null, null, 'typhoid', null, 'open'],
    ['Sneha Bhosale', 'Maternity Ward', 'C', 'doctor3', 2, 9, null, null, 'labour', null, 'open'],
    ['Farida Begum', 'General Ward', 'A', 'clinic', 1, 14, null, null, 'diabetes', null, 'open'],
    ['Vasanth Kumar', 'ICU', 'A', 'doctor', 0, null, null, null, 'chestpain', null, 'open'],
  ];
  const METHODS = ['cash', 'upi', 'card'];
  let drafts = 0;
  for (const [n, row] of STAYS.entries()) {
    const [name, ward, doc, admitter, ago, hour, days, dHour, caseKey, transfer, billState] = row;
    const c = CASES[caseKey];
    const patientId = P[name];
    if (!patientId) continue;
    // Admitted today: a few hours ago. Discharged "today": an hour or two ago.
    const tA = hour === null ? NOW - 5 * HOUR : at(ago, hour);
    const current = billState === 'open';
    const tD = current
      ? Infinity
      : days === 0 && dHour === null
        ? NOW - (70 + n) * MIN
        : at(ago - days, dHour);
    const end = current ? NOW : tD;
    if (!free(busyPatients, patientId, tA, end)) continue;
    occupy(busyPatients, patientId, tA - DAY, current ? Infinity : tD + DAY);
    const tT = transfer ? tA + transfer[0] * HOUR : null;
    let firstBed;
    let secondBed = null;
    try {
      firstBed = bedIn(ward, tA, transfer ? tT : current ? Infinity : end);
      if (transfer) secondBed = bedIn(transfer[1], tT, current ? Infinity : end);
    } catch (err) {
      warnings.push(`${name}: ${err.message}`);
      continue;
    }
    const ep = { patientId, orders: [], notes: [], admissionId: null };
    const doctorLogin = DOC[doc];

    on(tA, async () => {
      const admission = await as(admitter, () =>
        call(
          'POST',
          '/ipd/admissions',
          {
            patientId,
            bedId: firstBed.id,
            attendingDoctorId: doctors[doc].id,
            admissionNotes: `${c.assessment}; admitted for care`,
          },
          { 'Idempotency-Key': key('adm') },
        ),
      );
      ep.admissionId = admission.id;
      ep.encounterId = admission.encounterId;
      // Readings and notes check the admission time, so it moves back now.
      await withSystem(db, async (trx) => {
        await trx('ipd_admissions')
          .where({ organization_id: org, id: admission.id })
          .update({ admitted_at: new Date(tA), bed_assigned_at: new Date(tA) });
        await trx('encounters')
          .where({ organization_id: org, id: admission.encounterId })
          .update({ started_at: new Date(tA), created_at: new Date(tA) });
      });
    });
    openBill(ep, tA + 20 * MIN, () => ({ patientId, admissionId: ep.admissionId }));

    // Nursing readings: every 4 h (ICU) or 6 h while in hospital now; every 8 h, at most ten,
    // for past stays.
    const every = current ? (ward === 'ICU' ? 4 : 6) : 8;
    const obsEnd = Math.min(end, LATEST) - 20 * MIN;
    const span = Math.max(HOUR, obsEnd - tA);
    const plan = VITALS[c.profile];
    let i = 0;
    for (let t = tA + 30 * MIN; t <= obsEnd && (current || i < 10); t += every * HOUR, i += 1) {
      const k = i;
      const when = t;
      on(when, async () => {
        const obs = await as(k % 2 ? 'nurse2' : 'nurse', () =>
          call(
            'POST',
            `/nursing/admissions/${ep.admissionId}/observations`,
            { ...plan(k, (when - tA) / span), recordedAt: iso(when) },
            { 'Idempotency-Key': key('obs') },
          ),
        );
        // A typing error corrected with a reason (on Farida's chart; the original stays, marked).
        if (name === 'Farida Begum' && k === 2) {
          const typo = await as('nurse', () =>
            call(
              'POST',
              `/nursing/admissions/${ep.admissionId}/observations`,
              { pulse: 192, spo2: 97, recordedAt: obs.recordedAt },
              { 'Idempotency-Key': key('obs') },
            ),
          );
          await as('nurse', () =>
            call(
              'POST',
              `/nursing/observations/${typo.id}/correct`,
              { pulse: 92, spo2: 97, reason: 'Typing error: pulse is 92' },
              { 'Idempotency-Key': key('obsfix') },
            ),
          );
        }
      });
    }

    // Ward rounds: the admission note (with the prescription) and one later round.
    const round1 = tA + (current && ago === 0 ? 50 * MIN : 75 * MIN);
    writeNote(
      ep,
      round1,
      doc,
      {
        chiefComplaint: c.complaint,
        history: c.history,
        examination: c.exam,
        assessment: c.assessment,
        icd10Code: c.icd,
        plan: c.plan,
      },
      c.meds,
    );
    fill(ep, round1 + 50 * MIN);
    // Tests: the first right after the admission note, the rest on the next round.
    for (const [j, lab] of c.labs.entries()) {
      const tLab = round1 + (20 + j * 7) * MIN + (j >= 2 ? 14 * HOUR : 0);
      if (tLab < Math.min(end, LATEST) - 2 * HOUR || j < 2)
        orderTest(
          ep,
          Math.min(tLab, LATEST - 30 * MIN),
          lab,
          doctorLogin,
          j === 0 && ward === 'ICU' ? 'urgent' : 'routine',
        );
    }
    const round2 = at(Math.max(0, ago - 1), 10, 30 + (n % 20));
    if (
      (current || days >= 3) &&
      round2 > round1 + 6 * HOUR &&
      round2 < Math.min(end, LATEST) - HOUR
    ) {
      // One patient in hospital now has today's round still being written (a draft).
      const sign = !(current && drafts < 1 && round2 > NOW - DAY);
      if (!sign) drafts += 1;
      writeNote(
        ep,
        round2,
        doc,
        {
          chiefComplaint: `Ward round, day ${Math.round((round2 - tA) / DAY) + 1}`,
          examination: 'Comfortable. Nursing chart reviewed.',
          assessment: `${c.assessment}; improving`,
          plan: current ? 'Continue current care.' : 'Plan discharge if stable tomorrow.',
        },
        null,
        sign,
      );
    }
    if (transfer) {
      on(tT, async () => {
        await beforeDbNow(ep.admissionId, ep.encounterId);
        const moved = await as('clinic', () =>
          call(
            'POST',
            `/ipd/admissions/${ep.admissionId}/transfer`,
            { bedId: secondBed.id, reason: 'Stable; stepped down from the ICU' },
            { 'Idempotency-Key': key('move') },
          ),
        );
        const fromId = ep.admissionId;
        ep.admissionId = moved.id ?? moved.admission?.id;
        await withSystem(db, async (trx) => {
          await trx('ipd_admissions')
            .where({ organization_id: org, id: fromId })
            .update({
              admitted_at: new Date(tA),
              bed_assigned_at: new Date(tA),
              transferred_at: new Date(tT),
            });
          await trx('ipd_admissions')
            .where({ organization_id: org, id: ep.admissionId })
            .update({ admitted_at: new Date(tA), bed_assigned_at: new Date(tT) });
          await trx('encounters')
            .where({ organization_id: org, id: ep.encounterId })
            .update({ started_at: new Date(tA) });
        });
      });
    }

    // Charges: bed days, doctor visits and procedures, added the day before discharge (or now).
    const stayDays = Math.max(1, Math.ceil(((current ? NOW : tD) - tA) / DAY));
    const tCharge = current ? LATEST - 40 * MIN : tD - 2 * HOUR;
    addLines(ep, Math.max(tCharge, tA + 25 * MIN), () => {
      const firstDays = transfer ? Math.max(1, Math.ceil((tT - tA) / DAY)) : stayDays;
      const lines = [
        {
          category: 'bed',
          description: RATE[ward][0],
          unitPrice: RATE[ward][1],
          quantity: String(firstDays),
          serviceDate: dateOf(tA),
        },
      ];
      if (transfer)
        lines.push({
          category: 'bed',
          description: RATE[transfer[1]][0],
          unitPrice: RATE[transfer[1]][1],
          quantity: String(Math.max(1, stayDays - firstDays)),
          serviceDate: dateOf(tT),
        });
      lines.push({
        category: 'consultation',
        description: 'Doctor visits (inpatient)',
        unitPrice: '600',
        quantity: String(stayDays),
        serviceDate: dateOf(tA),
      });
      for (const [description, unitPrice] of c.procedures)
        lines.push({
          category: 'procedure',
          description,
          unitPrice,
          quantity: '1',
          serviceDate: dateOf(Math.min(tA + 5 * HOUR, LATEST)),
        });
      if (!current)
        lines.push({
          category: 'other',
          description: 'Admission kit and medical records',
          unitPrice: '350',
          quantity: '1',
          serviceDate: dateOf(tA),
        });
      return lines;
    });

    if (!current) {
      on(tD, async () => {
        const assigned = await withSystem(db, (trx) =>
          trx('ipd_admissions')
            .where({ organization_id: org, id: ep.admissionId })
            .first('bed_assigned_at'),
        );
        await beforeDbNow(ep.admissionId, ep.encounterId);
        await as(doctorLogin, () =>
          call('POST', `/ipd/admissions/${ep.admissionId}/discharge`, {
            dischargeSummary: `${c.assessment}. Treated and improved. Medicines as prescribed; follow-up in the outpatient clinic in one week.`,
          }),
        );
        await withSystem(db, async (trx) => {
          await trx('ipd_admissions')
            .where({ organization_id: org, id: ep.admissionId })
            .update({
              admitted_at: new Date(tA),
              bed_assigned_at: assigned.bed_assigned_at,
              discharged_at: new Date(tD),
            });
          await trx('encounters')
            .where({ organization_id: org, id: ep.encounterId })
            .update({ started_at: new Date(tA), ended_at: new Date(tD) });
        });
      });
      const m = METHODS[n % 3];
      const pays = {
        paid: [[tD - 10 * MIN, 1, m]],
        part: [[tD - 10 * MIN, 0.6, 'cash']],
        settled: [
          [tD - 10 * MIN, 0.5, 'card'],
          [tD + 3 * DAY, 1, 'upi'],
        ],
        due: [],
      }[billState];
      settle(ep, tD - 25 * MIN, 'finalized', pays);
    }
  }

  // ------------------------------------------------------------------ outpatient visits
  // Completed tokens of the last two weeks (the synthetic past queue), at most one visit per
  // patient a day, never while the patient was in a bed.
  const docKey = Object.fromEntries(Object.entries(doctors).map(([k, d]) => [d.id, k]));
  const skip = new Set([P['Aasha Rao'], P['Lata Rao']]);
  const past = await withSystem(db, (trx) =>
    trx('queue_entries')
      .where({ organization_id: org, status: 'completed' })
      .whereBetween('queue_date', [addDays(today, -13), addDays(today, -1)])
      .orderBy(['queue_date', 'started_at'])
      .select('id', 'patient_id', 'doctor_id', 'queue_date', 'started_at', 'completed_at'),
  );
  const byDay = new Map();
  for (const e of past) byDay.set(e.queue_date, [...(byDay.get(e.queue_date) ?? []), e]);
  const STATES = ['paid', 'paid', 'part', 'paid', 'paid', 'due', 'paid', 'cancelled', 'paid'];
  let v = 0;
  const caseTurn = { A: 0, B: 0, C: 0, D: 0 };
  for (const [day, entries] of byDay) {
    const used = new Set();
    let taken = 0;
    for (const want of ['A', 'D', 'C', 'B', 'A']) {
      const e = entries.find(
        (x) =>
          docKey[x.doctor_id] === want &&
          !used.has(x.patient_id) &&
          !skip.has(x.patient_id) &&
          free(busyPatients, x.patient_id, Date.parse(x.started_at), Date.parse(x.completed_at)),
      );
      if (!e || taken >= 2) continue;
      used.add(e.patient_id);
      taken += 1;
      v += 1;
      const doc = want;
      const list = OPD_CASES[doc];
      const oc = list[caseTurn[doc]++ % list.length];
      const t0 = Date.parse(e.started_at);
      const ep = { patientId: e.patient_id, queueEntryId: e.id, orders: [], notes: [] };
      const recent = Date.parse(`${day}T00:00:00+05:30`) > NOW - 3 * DAY;
      // A few recent notes are still drafts (the doctor finishes them later).
      const sign = !(recent && v % 3 === 0);
      let state = STATES[v % STATES.length];
      if (state === 'cancelled' && (oc.meds || oc.labs)) state = 'paid';
      openBill(ep, t0 - 6 * MIN, () => ({ patientId: e.patient_id, branchId }));
      addLines(ep, t0 - 5 * MIN, () => [
        {
          category: 'consultation',
          description: 'OPD consultation',
          unitPrice: FEE[doc],
          quantity: '1',
          serviceDate: day,
        },
      ]);
      writeNote(
        ep,
        t0 + 2 * MIN,
        doc,
        {
          chiefComplaint: oc.complaint,
          assessment: oc.assessment,
          ...(oc.icd ? { icd10Code: oc.icd } : {}),
          plan: oc.plan,
          ...(sign && v % 4 === 0 ? { followUpDate: addDays(day, 14) } : {}),
        },
        oc.meds,
        sign,
      );
      for (const [j, lab] of (oc.labs ?? []).entries())
        orderTest(ep, t0 + (15 + j) * MIN, lab, DOC[doc]);
      // Most prescriptions are filled here; some patients buy elsewhere (they stay pending).
      if (sign && oc.meds && v % 3 !== 0) fill(ep, t0 + 30 * MIN);
      // An addendum after the report came back, on two of the visits.
      if (sign && oc.labs && v % 5 === 1) {
        on(t0 + 30 * HOUR, async () => {
          const note = ep.notes[0];
          if (!note?.view) return;
          const k = key('add');
          const a = await as(DOC[doc], () =>
            call(
              'POST',
              `/clinical/notes/${note.id}/addenda`,
              {
                text: 'Addendum: test report reviewed; plan unchanged, patient informed by phone.',
              },
              { 'Idempotency-Key': k },
            ),
          );
          mark('clinical_note_addenda', { id: a.id }, { created_at: new Date(t0 + 30 * HOUR) });
        });
      }
      const tF = t0 + 40 * MIN;
      const m = METHODS[v % 3];
      settle(
        ep,
        tF,
        state,
        {
          paid: [[tF + 3 * MIN, 1, m]],
          part: [
            [tF + 3 * MIN, 0.5, 'cash'],
            [tF + 2 * DAY, 1, 'upi'],
          ],
          due: [],
          cancelled: [],
        }[state],
      );
    }
  }

  // ------------------------------------------------------------------ run everything in time order
  events.sort((a, b) => a.t - b.t || a.seq - b.seq);
  // A failed step is reported and the rest still runs (like the sections of the main seed).
  for (const e of events) {
    try {
      await e.run();
    } catch (err) {
      warnings.push(`${new Date(e.t).toISOString()}: ${err.message}`);
    }
  }

  // ------------------------------------------------------------------ move the timestamps back
  await withSystem(db, async (trx) => {
    const guards = [
      ['clinical_notes', 'clinical_notes_guard'],
      ['prescriptions', 'prescriptions_guard'],
      ['prescription_items', 'prescription_items_guard'],
      ['clinical_note_addenda', 'clinical_note_addenda_guard'],
      ['diagnostic_orders', 'diagnostic_orders_final'],
      ['diagnostic_results', 'diagnostic_results_final'],
      ['pharmacy_dispenses', 'pharmacy_dispenses_immutable'],
      ['inventory_movements', 'inventory_movements_immutable'],
      ['bill_line_items', 'bill_line_items_draft_only'],
      ['bill_payments', 'bill_payments_immutable'],
    ];
    for (const [table, trigger] of guards)
      await trx.raw('ALTER TABLE ?? DISABLE TRIGGER ??', [table, trigger]);
    for (const [table, where, set] of later) {
      if (table === 'prescription_items_of_note') {
        await trx('prescription_items')
          .where({ organization_id: org })
          .whereIn(
            'prescription_id',
            trx('prescriptions')
              .where({ organization_id: org, ...where })
              .select('id'),
          )
          .update({ created_at: set });
        continue;
      }
      await trx(table)
        .where({ organization_id: org, ...where })
        .update(set);
    }
    // Hand-entered charges: entered on their service date, never after the bill was finalized.
    await trx.raw(
      `UPDATE bill_line_items l
          SET created_at = LEAST(coalesce(pb.finalized_at, ?::timestamptz),
                                 GREATEST(pb.created_at, (l.service_date + time '11:00') AT TIME ZONE 'Asia/Kolkata'))
         FROM patient_bills pb
        WHERE pb.organization_id = l.organization_id AND pb.id = l.bill_id
          AND l.organization_id = ? AND l.source_ref IS NULL AND l.bill_id = ANY(?::uuid[])`,
      [new Date(LATEST), org, historyBills],
    );
    for (const [table, trigger] of guards)
      await trx.raw('ALTER TABLE ?? ENABLE TRIGGER ??', [table, trigger]);
  });
  return { warnings };
}
