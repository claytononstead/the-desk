export type LockedCall = {
  id: string;
  sport: string;
  away: string;
  home: string;
  meanAway: number;
  meanHome: number;
  marginSd: number;
  homeWin: number;
  outs: string[];
  at: string;
  american: number | null;
  bet: string;
};

export type MissNote = {
  cause: "injuries" | "minutes" | "matchup" | "variance" | "estimate" | "hit";
  text: string;
  points: number;
};

export function explainMiss(call: LockedCall, awayScore: number, homeScore: number, outsNow: string[]): MissNote {
  const sd = Math.max(call.marginSd, call.sport === "nhl" ? 1.3 : 8);
  const projMargin = call.meanHome - call.meanAway;
  const finalMargin = homeScore - awayScore;
  const miss = Math.abs(finalMargin - projMargin);
  const awayErr = awayScore - call.meanAway;
  const homeErr = homeScore - call.meanHome;
  const bothOff = Math.abs(awayErr) > sd * 0.75 && Math.abs(homeErr) > sd * 0.75 && awayErr * homeErr > 0;
  const oneOff =
    (Math.abs(awayErr) > sd * 1.2 && Math.abs(homeErr) < sd * 0.65) ||
    (Math.abs(homeErr) > sd * 1.2 && Math.abs(awayErr) < sd * 0.65);
  const pickedHome = call.homeWin >= 0.5;
  const pickedWon = pickedHome ? homeScore > awayScore : awayScore > homeScore;
  const late = outsNow.filter((name) => !call.outs.some((out) => out.toLowerCase() === name.toLowerCase()));
  const line = `${call.away} ${awayScore}–${homeScore} ${call.home}. Model had ${call.meanAway.toFixed(0)}–${call.meanHome.toFixed(0)}.`;
  const points = Math.round(miss);

  if (pickedWon && miss <= sd) {
    return { cause: "hit", points, text: `${line} The result sat inside the noise.` };
  }
  if (late.length > 0 && !pickedWon) {
    return { cause: "injuries", points, text: `${line} ${late.slice(0, 2).join(", ")} was out and was not on the locked report.` };
  }
  if (miss <= sd) {
    return { cause: "variance", points, text: `${line} Inside one standard deviation. The price lost to noise, not a bad read.` };
  }
  if (bothOff) {
    return { cause: "matchup", points, text: `${line} Both sides missed the same way. The pace or matchup assumption was wrong.` };
  }
  if (oneOff) {
    return {
      cause: "minutes",
      points,
      text: `${line} One side's score left the projection and the other did not. That is minutes, not the matchup.`,
    };
  }
  return {
    cause: "estimate",
    points,
    text: `${line} The miss is ${miss.toFixed(0)} points, past what this model calls normal. The probability was off.`,
  };
}
