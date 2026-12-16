// Demo content. All people are fictional. Options marked `true` are correct.

export const SUBJECTS = [
  { id: 1, name: 'Mathematics', code: 'math', topics: ['Arithmetic', 'Algebra', 'Geometry', 'Probability'] },
  { id: 2, name: 'Science', code: 'sci', topics: ['Physics', 'Chemistry', 'Biology'] },
  { id: 3, name: 'Computer Science', code: 'cs', topics: ['Programming Basics', 'Web Development', 'Databases', 'Networking'] },
  { id: 4, name: 'English', code: 'eng', topics: ['Grammar', 'Vocabulary'] },
];

export const TOPIC_CODES = {
  Arithmetic: 'arith',
  Algebra: 'alg',
  Geometry: 'geo',
  Probability: 'prob',
  Physics: 'phy',
  Chemistry: 'chem',
  Biology: 'bio',
  'Programming Basics': 'prog',
  'Web Development': 'web',
  Databases: 'db',
  Networking: 'net',
  Grammar: 'gram',
  Vocabulary: 'vocab',
};

const single = (difficulty, text, options) => ({ type: 'single', difficulty, text, options });
const multiple = (difficulty, text, options) => ({ type: 'multiple', difficulty, text, options });
const trueFalse = (difficulty, text, answer) => ({ type: 'truefalse', difficulty, text, answer });
const typed = (difficulty, text, accepted, nearMisses, caseSensitive = false) => ({
  type: 'text',
  difficulty,
  text,
  accepted,
  nearMisses,
  caseSensitive,
});

// Keys look like "math.arith.1": subject code, topic code, position in the topic.
export const QUESTION_BANK = {
  Mathematics: {
    Arithmetic: [
      single('easy', 'What is 15% of 200?', [['30', true], ['15'], ['20'], ['35']]),
      single('easy', 'What is the value of 7 × 8?', [['56', true], ['54'], ['64'], ['48']]),
      typed('easy', 'What is 144 ÷ 12? Write only the number.', ['12', 'twelve'], ['14', '1.2', '12.5']),
      trueFalse('easy', 'Every prime number is odd.', false),
      single('medium', 'What is the LCM of 12 and 18?', [['36', true], ['72'], ['6'], ['24']]),
      multiple('medium', 'Which of these numbers are divisible by 3?', [['27', true], ['41'], ['51', true], ['62']]),
    ],
    Algebra: [
      single('easy', 'If 2x + 3 = 11, what is x?', [['4', true], ['3'], ['5'], ['7']]),
      single('medium', 'What are the roots of x² − 5x + 6 = 0?', [['2 and 3', true], ['−2 and −3'], ['1 and 6'], ['−1 and 6']]),
      trueFalse('easy', '(a + b)² = a² + b² for all numbers a and b.', false),
      typed('medium', 'If 3(x + 4) − 2x = 20, what is x? Write only the number.', ['8', 'x=8', 'x = 8'], ['6', '28', 'x=6']),
      multiple('medium', 'Which numbers are solutions of x² = 16?', [['4', true], ['−4', true], ['8'], ['16']]),
      single('hard', 'If f(x) = 2x² − 3x + 1, what is f(2)?', [['3', true], ['5'], ['1'], ['7']]),
    ],
    Geometry: [
      single('easy', 'What is the sum of the interior angles of a triangle?', [['180°', true], ['90°'], ['270°'], ['360°']]),
      single('medium', 'What is the area of a circle with radius 7 cm? Use π = 22/7.', [['154 cm²', true], ['44 cm²'], ['49 cm²'], ['308 cm²']]),
      trueFalse('easy', 'Every square is also a rectangle.', true),
      typed(
        'medium',
        'A right-angled triangle has legs of 6 cm and 8 cm. How long is the hypotenuse, in cm? Write only the number.',
        ['10', '10 cm', '10cm'],
        ['14', '100'],
      ),
      multiple('hard', 'Which sets of side lengths can form a right-angled triangle?', [['3, 4, 5', true], ['5, 12, 13', true], ['2, 3, 4'], ['8, 15, 17', true]]),
      single('medium', 'How many diagonals does a hexagon have?', [['9', true], ['6'], ['12'], ['15']]),
    ],
    Probability: [
      single('easy', 'A fair coin is tossed once. What is the probability of getting heads?', [['1/2', true], ['1/4'], ['1'], ['0']]),
      single('medium', 'A fair die is rolled once. What is the probability of getting a number greater than 4?', [['1/3', true], ['1/6'], ['1/2'], ['2/3']]),
      trueFalse('medium', 'The probability of an event can be greater than 1.', false),
      single('hard', 'Two fair coins are tossed. What is the probability of getting at least one head?', [['3/4', true], ['1/2'], ['1/4'], ['1']]),
    ],
  },
  Science: {
    Physics: [
      single('easy', 'What is the SI unit of force?', [['Newton', true], ['Joule'], ['Watt'], ['Pascal']]),
      single('medium', 'A car travels 120 km in 2 hours. What is its average speed?', [['60 km/h', true], ['240 km/h'], ['40 km/h'], ['30 km/h']]),
      trueFalse('easy', 'Sound can travel through a vacuum.', false),
      multiple('medium', 'Which of these are vector quantities?', [['Velocity', true], ['Speed'], ['Force', true], ['Mass'], ['Displacement', true]]),
      typed('medium', 'What is the SI unit of electrical resistance?', ['ohm', 'ohms', 'Ω'], ['volt', 'ampere', 'ohm meter']),
      single('hard', 'A 2 kg object accelerates at 3 m/s². What is the net force acting on it?', [['6 N', true], ['1.5 N'], ['5 N'], ['0.67 N']]),
    ],
    Chemistry: [
      single('easy', 'What is the chemical symbol for sodium?', [['Na', true], ['S'], ['So'], ['Sd']]),
      single('easy', 'What is the pH of pure water at 25 °C?', [['7', true], ['0'], ['14'], ['1']]),
      trueFalse('medium', 'Rusting of iron is a chemical change.', true),
      multiple('medium', 'Which of these are noble gases?', [['Helium', true], ['Neon', true], ['Nitrogen'], ['Argon', true], ['Oxygen']]),
      typed('easy', 'Write the chemical formula of water. Capital letters matter.', ['H2O', 'H₂O'], ['h2o', 'HO2', 'H2O2'], true),
      single('medium', 'Which gas is released when zinc reacts with dilute hydrochloric acid?', [['Hydrogen', true], ['Oxygen'], ['Chlorine'], ['Carbon dioxide']]),
    ],
    Biology: [
      single('easy', 'Which part of the cell is known as its powerhouse?', [['Mitochondria', true], ['Nucleus'], ['Ribosome'], ['Golgi apparatus']]),
      single('easy', 'Which blood cells help the body fight infections?', [['White blood cells', true], ['Red blood cells'], ['Platelets'], ['Plasma']]),
      trueFalse('easy', 'Plants release oxygen during photosynthesis.', true),
      multiple('medium', 'Which of these are parts of the human digestive system?', [['Stomach', true], ['Oesophagus', true], ['Lungs'], ['Small intestine', true], ['Kidneys']]),
      typed('medium', 'What is the green pigment in leaves that absorbs light for photosynthesis?', ['chlorophyll'], ['chlorophyl', 'chloroplast', 'carotene']),
      single('hard', 'How many chromosomes are there in a normal human body cell?', [['46', true], ['23'], ['44'], ['48']]),
    ],
  },
  'Computer Science': {
    'Programming Basics': [
      single('easy', 'Which of these is NOT a programming language?', [['HTML', true], ['Python'], ['Java'], ['C++']]),
      trueFalse('easy', 'In most programming languages, the first element of an array has index 0.', true),
      single('medium', 'What does console.log(typeof null) print in JavaScript?', [['object', true], ['null'], ['undefined'], ['number']]),
      multiple('medium', 'Which of these are loop statements in JavaScript?', [['for', true], ['while', true], ['do...while', true], ['switch'], ['if']]),
      typed('medium', 'Which JavaScript keyword declares a variable that cannot be reassigned?', ['const'], ['Const', 'let', 'final'], true),
      single('hard', 'What is the time complexity of binary search on a sorted array of n items?', [['O(log n)', true], ['O(n)'], ['O(n log n)'], ['O(1)']]),
    ],
    'Web Development': [
      single('easy', 'What does HTML stand for?', [
        ['HyperText Markup Language', true],
        ['Hyperlink and Text Markup Language'],
        ['High Transfer Markup Language'],
        ['HyperText Machine Language'],
      ]),
      single('medium', 'Which HTTP status code means the page was not found?', [['404', true], ['200'], ['500'], ['301']]),
      multiple('medium', 'Which of these are valid HTTP methods?', [['GET', true], ['POST', true], ['FETCH'], ['DELETE', true], ['SEND']]),
      trueFalse('easy', 'CSS is used to style web pages.', true),
      typed('medium', 'Which CSS property changes the colour of text?', ['color'], ['colour', 'font-color', 'text-color']),
      single('hard', 'Which status code means the user is logged in but not allowed to access the resource?', [['403', true], ['401'], ['404'], ['400']]),
    ],
    Databases: [
      single('easy', 'Which SQL statement reads data from a table?', [['SELECT', true], ['GET'], ['READ'], ['FETCH']]),
      trueFalse('medium', 'A primary key column can contain duplicate values.', false),
      multiple('medium', 'Which of these are SQL aggregate functions?', [['COUNT', true], ['SUM', true], ['AVG', true], ['CONCAT'], ['UPPER']]),
      typed('medium', 'Which SQL clause filters the rows returned by a SELECT query?', ['WHERE'], ['HAVING', 'FILTER', 'ORDER BY']),
      single('hard', 'Which JOIN returns only the rows that have matching values in both tables?', [['INNER JOIN', true], ['LEFT JOIN'], ['RIGHT JOIN'], ['FULL OUTER JOIN']]),
    ],
    Networking: [
      single('easy', 'What does IP stand for in "IP address"?', [['Internet Protocol', true], ['Internal Port'], ['Internet Provider'], ['Interface Program']]),
      single('medium', 'Which port does HTTPS use by default?', [['443', true], ['80'], ['21'], ['8080']]),
      trueFalse('medium', 'DNS translates domain names into IP addresses.', true),
      multiple('hard', 'Which of these are private IPv4 address ranges?', [['10.0.0.0/8', true], ['172.16.0.0/12', true], ['192.168.0.0/16', true], ['8.8.8.0/24']]),
    ],
  },
  English: {
    Grammar: [
      single('easy', 'Choose the correct sentence.', [
        ["She doesn't like coffee.", true],
        ["She don't like coffee."],
        ['She not like coffee.'],
        ["She doesn't likes coffee."],
      ]),
      single('medium', 'Fill in the blank: Neither the teacher nor the students ___ ready.', [['were', true], ['was'], ['is'], ['has']]),
      trueFalse('easy', '"Their", "there" and "they\'re" have the same meaning.', false),
      typed('easy', 'Write the past tense of the verb "go".', ['went'], ['goed', 'gone', 'Went.']),
      multiple('medium', 'Which of these words are adverbs?', [['quickly', true], ['happy'], ['very', true], ['beautiful'], ['often', true]]),
      single('medium', 'Fill in the blank: I have lived here ___ 2019.', [['since', true], ['for'], ['from'], ['at']]),
    ],
    Vocabulary: [
      single('easy', 'Choose the word closest in meaning to "happy".', [['Joyful', true], ['Angry'], ['Tired'], ['Sad']]),
      single('medium', 'Choose the opposite of "ancient".', [['Modern', true], ['Old'], ['Historic'], ['Aged']]),
      typed('medium', 'Write the plural of "child".', ['children'], ['childs', 'childrens', 'child']),
      single('hard', 'What does "ubiquitous" mean?', [['Present everywhere', true], ['Very rare'], ['Extremely large'], ['Easily broken']]),
      trueFalse('medium', '"Benevolent" means kind and generous.', true),
      single('medium', 'Choose the correctly spelled word.', [['Necessary', true], ['Neccessary'], ['Necessery'], ['Nesessary']]),
    ],
  },
};

export const ARCHIVED_QUESTIONS = ['math.arith.2'];

export const STAFF = [
  { name: 'Sunita Rao', email: 'admin@quizarena.test', role: 'admin' },
  { name: 'Meera Iyer', email: 'meera@quizarena.test', role: 'teacher' },
  { name: 'Arjun Malhotra', email: 'arjun@quizarena.test', role: 'teacher' },
  { name: 'Kavita Joshi', email: 'kavita@quizarena.test', role: 'teacher' },
];

// teachers = emails of the teachers of each class
export const CLASSES = [
  {
    name: 'Class 10-A',
    teachers: ['meera@quizarena.test', 'arjun@quizarena.test'],
    students: ['Rohan Sharma', 'Aisha Khan', 'Kabir Singh', 'Ira Menon', 'Dev Patel', 'Nisha Rao', 'Arnav Gupta', 'Pooja Nair'],
  },
  {
    name: 'Class 10-B',
    teachers: ['meera@quizarena.test', 'kavita@quizarena.test'],
    students: ['Sameer Joshi', 'Riya Kapoor', 'Yash Agarwal', 'Tara Bhat', 'Neel Chatterjee', 'Simran Kaur', 'Varun Iyer', 'Zoya Siddiqui'],
  },
  {
    name: 'Class 11-Science',
    teachers: ['arjun@quizarena.test', 'kavita@quizarena.test'],
    students: ['Aditi Verma', 'Harsh Mehra', 'Krisha Shah', 'Manav Reddy', 'Anvi Desai', 'Om Kulkarni', 'Sia Malik', 'Parth Trivedi'],
  },
];

export const UNASSIGNED_STUDENTS = [
  { name: 'Mira Thomas', active: true },
  { name: 'Ayaan Qureshi', active: false },
];

const STANDARD = 'Answer every question. Each question shows its marks. Your answers are saved automatically, and the exam is submitted automatically when the time runs out.';

// Times: { days, hour, minute } relative to today, or { minutesAgo }.
export const EXAMS = [
  {
    title: 'Science Unit Test 1',
    teacher: 'meera@quizarena.test',
    classes: ['Class 10-A', 'Class 10-B'],
    status: 'published',
    opens: { days: -10, hour: 9 },
    closes: { days: -3, hour: 18 },
    durationMinutes: 30,
    passPercentage: 40,
    instructions: STANDARD,
    questions: ['sci.phy.1', 'sci.phy.2', 'sci.phy.3', 'sci.phy.5', 'sci.chem.1', 'sci.chem.2', 'sci.chem.3', 'sci.chem.5', 'sci.bio.1', 'sci.bio.5'],
  },
  {
    title: 'Mathematics Weekly Quiz',
    teacher: 'meera@quizarena.test',
    classes: ['Class 10-A'],
    status: 'published',
    opens: { days: -1, hour: 8 },
    closes: { days: 6, hour: 20 },
    durationMinutes: 20,
    passPercentage: 50,
    settings: { shuffleQuestions: true, shuffleOptions: true },
    instructions: `${STANDARD} Questions and options appear in a different order for each student.`,
    questions: ['math.arith.1', 'math.arith.3', 'math.arith.5', 'math.alg.1', 'math.alg.2', 'math.alg.4', 'math.geo.1', 'math.geo.2', 'math.prob.1', 'math.prob.2'],
  },
  {
    title: 'Quick Check: Web Basics (5 minutes)',
    teacher: 'arjun@quizarena.test',
    classes: ['Class 10-A', 'Class 11-Science'],
    status: 'published',
    opens: { minutesAgo: 120 },
    closes: { days: 10, hour: 20 },
    durationMinutes: 5,
    passPercentage: 50,
    settings: { negativeMarking: { enabled: true, deduction: 0.5 } },
    instructions: `${STANDARD} Wrong answers lose 0.5 marks. Unanswered questions lose nothing.`,
    questions: ['cs.web.1', 'cs.web.2', 'cs.web.3', 'cs.web.4', 'cs.web.5'],
  },
  {
    title: 'English Grammar Test',
    teacher: 'meera@quizarena.test',
    classes: ['Class 10-A', 'Class 10-B'],
    status: 'published',
    opens: { days: 2, hour: 10 },
    closes: { days: 2, hour: 18 },
    durationMinutes: 30,
    passPercentage: 40,
    instructions: STANDARD,
    questions: ['eng.gram.1', 'eng.gram.2', 'eng.gram.3', 'eng.gram.4', 'eng.gram.5', 'eng.gram.6', 'eng.vocab.1', 'eng.vocab.2'],
  },
  {
    title: 'Computer Science Mid-term',
    teacher: 'arjun@quizarena.test',
    classes: ['Class 10-A'],
    status: 'published',
    opens: { days: -20, hour: 9 },
    closes: { days: -15, hour: 18 },
    durationMinutes: 45,
    passPercentage: 40,
    instructions: STANDARD,
    questions: [
      'cs.prog.1',
      'cs.prog.2',
      'cs.prog.3',
      'cs.prog.4',
      'cs.prog.5',
      'cs.prog.6',
      'cs.web.6',
      'cs.db.1',
      'cs.db.2',
      'cs.db.3',
      'cs.db.4',
      'cs.net.1',
      'cs.net.2',
      'cs.net.3',
    ],
  },
  {
    title: 'Databases Practice Test',
    teacher: 'arjun@quizarena.test',
    classes: ['Class 11-Science'],
    status: 'draft',
    durationMinutes: 20,
    passPercentage: null,
    instructions: '',
    questions: ['cs.db.1', 'cs.db.2', 'cs.db.4'],
  },
  {
    title: 'Chemistry Quiz',
    teacher: 'meera@quizarena.test',
    classes: ['Class 10-A'],
    status: 'draft',
    opens: { days: 1, hour: 10 },
    closes: { days: 4, hour: 18 },
    durationMinutes: 15,
    passPercentage: 50,
    instructions: STANDARD,
    questions: ['sci.chem.1', 'sci.chem.2', 'sci.chem.3', 'sci.chem.4', 'sci.chem.5', 'sci.chem.6'],
  },
  {
    title: 'English Vocabulary Quiz',
    teacher: 'kavita@quizarena.test',
    classes: ['Class 10-B', 'Class 11-Science'],
    status: 'published',
    opens: { days: -8, hour: 9 },
    closes: { days: -5, hour: 18 },
    durationMinutes: 15,
    passPercentage: 50,
    instructions: STANDARD,
    questions: ['eng.vocab.1', 'eng.vocab.2', 'eng.vocab.3', 'eng.vocab.4', 'eng.vocab.5', 'eng.vocab.6'],
  },
];
