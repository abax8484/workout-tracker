// Built-in exercise list. The id is made from the FIRST name, and saved workouts refer to it,
// so never rename or remove an entry: only add new ones. Extra names after "/" are aliases
// used when matching imported programs. A trailing * means bodyweight (weight is optional).
const LIST = {
  Chest: ['Barbell Bench Press/Bench Press/Flat Bench Press', 'Incline Barbell Bench Press/Incline Bench Press', 'Dumbbell Bench Press/Flat DB Press/Flat DB Bench Press/DB Press', 'Incline Dumbbell Press/Incline DB Bench Press', 'Machine Chest Press/Chest Press', 'Incline Machine Press/Incline Machine Chest Press', 'Smith Machine Bench Press', 'Incline Smith Machine Press/Incline Smith Press', 'Pec Deck/Pec Deck Flye/Machine Fly', 'Cable Fly/Cable Crossover', 'Dumbbell Fly', 'Push-Up*', 'Dip*/Weighted Dip/Chest Dip'],
  Back: ['Deadlift/Barbell Deadlift/Conventional Deadlift', 'Pull-Up*/Weighted Pull-Up', 'Chin-Up*/Weighted Chin-Up', 'Lat Pulldown/Wide Grip Lat Pulldown', 'Machine Pulldown', 'Barbell Row/Bent Over Row/Bent Over Barbell Row', 'Pendlay Row', 'Single-Arm Dumbbell Row/Dumbbell Row/One-Arm Dumbbell Row', 'Seated Cable Row/Cable Row', 'T-Bar Row', 'Chest-Supported T-Bar Row', 'Machine Row/Chest-Supported Machine Row', 'Incline Chest-Supported Dumbbell Row/Chest-Supported Dumbbell Row', 'Helms Dumbbell Row/Helms Row', 'Meadows Row', 'Straight-Arm Pulldown', '45° Hyperextension*/Back Extension/Hyperextension', 'Barbell Shrug', 'Dumbbell Shrug'],
  Shoulders: ['Overhead Press/Barbell Overhead Press/Military Press/Standing Overhead Press', 'Seated Dumbbell Shoulder Press/Dumbbell Shoulder Press', 'Machine Shoulder Press', 'Cable Shoulder Press', 'Arnold Press/Standing Dumbbell Arnold Press', 'Dumbbell Lateral Raise/Lateral Raise/Side Lateral Raise', 'Cable Lateral Raise', 'Machine Lateral Raise', 'Face Pull/Cable Face Pull', 'Reverse Pec Deck/Reverse Fly Machine', 'Rear Delt Fly/Dumbbell Rear Delt Fly'],
  Arms: ['Barbell Curl', 'Dumbbell Curl/Dumbbell Bicep Curl/Bicep Curl', 'EZ-Bar Curl', 'Cable EZ-Bar Curl', 'Cable Curl', 'Hammer Curl/Dumbbell Hammer Curl', 'Incline Dumbbell Curl', 'Preacher Curl', 'Dumbbell Preacher Curl', 'Spider Curl', 'Bayesian Cable Curl/Bayesian Curl', 'Inverse Zottman Curl', 'Triceps Pushdown/Cable Triceps Pushdown/Rope Pushdown', 'Overhead Cable Triceps Extension/Overhead Triceps Extension', 'EZ-Bar Skull Crusher/Skull Crusher', 'Dumbbell French Press', 'Close-Grip Bench Press'],
  Legs: ['Barbell Back Squat/Back Squat/Squat/Barbell Squat', 'Front Squat', 'Hack Squat', 'Machine Squat', 'Goblet Squat', 'Leg Press', 'Single-Leg Leg Press', 'Romanian Deadlift/RDL/Barbell Romanian Deadlift', 'Dumbbell Romanian Deadlift/DB RDL', 'Dumbbell Bulgarian Split Squat/Bulgarian Split Squat', 'Dumbbell Walking Lunge/Walking Lunge', 'Dumbbell Step-Up/Step-Up', 'Leg Extension', 'Seated Leg Curl/Seated Hamstring Curl', 'Lying Leg Curl/Lying Hamstring Curl', 'Nordic Ham Curl*/Nordic Curl', 'Glute-Ham Raise*', 'Hip Thrust/Barbell Hip Thrust', 'Standing Calf Raise', 'Seated Calf Raise', 'Leg Press Toe Press/Leg Press Calf Raise', 'Hip Abduction Machine/Hip Abduction', 'Hip Adduction Machine/Hip Adduction'],
  Core: ['Cable Crunch', 'Machine Crunch', 'Plate-Weighted Crunch/Weighted Crunch', 'Crunch*', 'Sit-Up*', 'Hanging Leg Raise*', 'Reverse Crunch*', 'Roman Chair Crunch*/Roman Chair Leg Raise', 'Ab Wheel Rollout*'],
};
export const MUSCLES = ['Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps', 'Quads', 'Hamstrings', 'Glutes', 'Calves', 'Core'];
export const GROUPS = [...MUSCLES, 'Other'];
export const LIBRARY = Object.entries(LIST).flatMap(([group, rows]) => rows.map(row => {
  const bodyweight = row.includes('*');
  const [name, ...aliases] = row.replace('*', '').split('/');
  return { id: 'lib-' + name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name, aliases, group, bodyweight };
}));

export const programPrompt = (names, sources = []) => `I've attached a workout program as a PDF. Please convert it into a file for my workout tracker app.

Reply with ONE JSON code block and nothing else, in exactly this shape:

{
  "format": "workout-program",
  "version": 1,
  "name": "Program name",
  "source": "Coach or brand who made it",
  "notes": "Optional, one or two sentences",
  "weeks": [
    {
      "name": "Week 1",
      "repeat": 4,
      "days": [
        {
          "name": "Upper",
          "exercises": [
            {
              "name": "Dumbbell Bench Press",
              "label": "Heavy",
              "warmup": "2-3",
              "sets": 1,
              "reps": "4-6",
              "effort": "RPE 8-9",
              "rest_seconds": 180,
              "superset": "",
              "drop_set": "",
              "substitutes": ["Machine Chest Press", "Dip"],
              "bodyweight": false,
              "notes": "Short form cue"
            }
          ]
        }
      ]
    }
  ]
}

Rules:
- Read the tables carefully by looking at each page. Include every week and every day, in order. Do not invent, skip or "improve" anything.
- "source" is the coach, brand or website the program comes from.${sources.length ? ` If it is one of these, spell it the same way: ${sources.join('; ')}.` : ''} Leave it out if the PDF doesn't say.
- If several weeks in a row are identical, write them once and set "repeat" to how many weeks they cover. Otherwise leave "repeat" out.
- "sets" is the number of working sets, not counting warm-ups. Put warm-up sets in "warmup" as text.
- "reps" is text, such as "8-10", "10 per leg" or "AMRAP". If each set has a different target, separate them with commas: "5, 3, 1".
- "effort" is text for RPE, RIR or percentages, such as "RPE 8" or "75% of 1RM". Commas work here too.
- "label" is only for versions of the same lift, such as "Heavy" and "Back off". Never put it in the name.
- "superset" is the letter for exercises done back to back: A1 and A2 both get "A". Leave out the A1/A2 from the name.
- "drop_set" is "all" if every set is a drop set, "last" if only the last set is, otherwise "".
- "bodyweight" is true if the exercise can be done with no added weight.
- Leave out any optional field that doesn't apply. Exercises that are timed or cardio: put them in the day's exercises with the time in "reps", such as "30 sec", and "bodyweight": true.
- If an exercise means the same thing as one on this list, use the name from this list exactly. Otherwise use the program's own name.

My app's exercises: ${names.join('; ')}

If anything in the PDF looks unclear or like a misprint, still give me the JSON code block first, then list the unclear parts below it.`;
