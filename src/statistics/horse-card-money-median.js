// Median of individually verified race amounts in SEK.
// Unknown amounts are never zero-filled; a recorded zero is valid evidence.
// The result describes only the known races, not an estimated lifetime median.
export function medianKnownRaceMoneySek(values) {
  const known=(values||[]).filter(value=>Number.isSafeInteger(value)&&value>=0).sort((a,b)=>a-b);
  const knownStarts=known.length;
  if (!knownStarts) return {medianSek:null,knownStarts:0};
  const middle=Math.floor(knownStarts/2);
  const medianSek=knownStarts%2===1?known[middle]:
    known[middle-1]+(known[middle]-known[middle-1])/2;
  return {medianSek,knownStarts};
}

export function knownRaceMoneyCoverage(knownStarts,recordedStarts,careerStarts) {
  const validCareer=Number.isSafeInteger(careerStarts)&&careerStarts>0?careerStarts:null;
  return {
    knownStarts,
    careerStarts:validCareer,
    complete:validCareer!==null&&recordedStarts===validCareer&&knownStarts===validCareer
  };
}
