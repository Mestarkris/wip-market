import { Bitcoin, Briefcase, Clapperboard, Cpu, Landmark, TrendingUp, Trophy, type LucideIcon } from "lucide-react";

/** News categories in rail order, with the icon each uses in the rail, the strip and group headers. */
export const CATEGORIES: [string, string, LucideIcon][] = [
  ["sports", "Sports", Trophy], ["politics", "Politics", Landmark], ["crypto", "Crypto", Bitcoin], ["economy", "Economy", TrendingUp],
  ["business", "Business", Briefcase], ["tech", "Tech", Cpu], ["entertainment", "Entertainment", Clapperboard],
];
