import { formatDate } from '../engine/format';
import { beatTitle } from './guard';
import type { BeatId, BriefDigest, CategoryFact, GistTone, LifestyleFacts, Mood, Story, StoryBeat, StoryTip } from './types';

/**
 * Offline gist writer. Template lines in Naija Pidgin or plain English, built
 * only from the facts, so Insights tells a story with no network and no model.
 * Variants rotate by period so the copy feels fresh without flickering.
 */
const say = (tone: GistTone, pidgin: string, english: string) => (tone === 'pidgin' ? pidgin : english);

function seed(text: string): number {
  let hash = 7;
  for (const char of text) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return hash;
}
const pick = <T,>(items: readonly T[], key: string): T => items[seed(key) % items.length]!;

function categoryLine(tone: GistTone, top: CategoryFact, label: string): string {
  const { name, spent, count, share } = top;
  const times = `${count} ${count === 1 ? 'time' : 'times'}`;
  if (tone === 'english') {
    return `${name} led your spending ${label} at ${spent.text}, ${share}% of the total across ${count} ${count === 1 ? 'payment' : 'payments'}.`;
  }
  switch (name) {
    case 'Food': return `Oga, you don too chop food ooo! ${spent.text} for food alone ${label}, ${times}. Belle sweet, but pocket dey cry.`;
    case 'Transport': return `This Lagos transport no be small thing o. ${spent.text} for movement ${label}. If e continue like this, Lagos go send you go back village or you go just buy car!`;
    case 'Fuel': return `Fuel don drink ${spent.text} ${label}. That tank get strong thirst o.`;
    case 'Data & airtime': case 'Data': return `Na data dey hold you! ${spent.text} for data and airtime ${label}. Abeg, no be only reels and status.`;
    case 'Shopping': return `Cart don full! ${spent.text} for shopping ${label}, ${times}. Add to cart no be savings plan o.`;
    case 'Bills': return `Bills na bills: ${spent.text} for light, cable and co ${label}. NEPA and DStv no dey beg.`;
    case 'Rent': return `Landlord collect ${spent.text} ${label}. Roof over head no be beans.`;
    case 'Betting': return `${spent.text} enter betting ${label}. Oga, bookie no dey lose. Make we keep eye for am.`;
    case 'Bank charges': return `Bank charges quietly collect ${spent.text} ${label}. Small small, e dey add up.`;
    default: return `${name} carry first with ${spent.text} ${label}, ${share}% of everything you spend.`;
  }
}

function changeLine(tone: GistTone, top: CategoryFact, previousLabel: string): string | null {
  if (top.change === null || Math.abs(top.change) < 20) return null;
  return top.change > 0
    ? say(tone, `E don rise ${top.change}% compared to ${previousLabel}, extra ${top.difference.text}.`, `That is up ${top.change}% on ${previousLabel}, ${top.difference.text} more.`)
    : say(tone, `Good news: e don drop ${-top.change}% compared to ${previousLabel}. Well done!`, `That is down ${-top.change}% on ${previousLabel}.`);
}

function headline(tone: GistTone, facts: LifestyleFacts): { text: string; mood: Mood } {
  const { totals, categories, period } = facts;
  const top = categories[0];
  if (!totals.spent.kobo && !totals.earned.kobo) return { mood: 'steady', text: say(tone, 'Your ledger still dey quiet o', 'Nothing recorded for this period yet') };
  if (totals.earned.kobo > 0 && totals.spent.kobo > totals.earned.kobo) return { mood: 'alarm', text: say(tone, 'Wahala! Wetin comot pass wetin enter', 'You spent more than you earned') };
  if (top && top.share >= 35) return { mood: top.share >= 50 ? 'warning' : 'steady', text: say(tone, `Oga! ${top.name} don chop ${top.share}% of your money`, `${top.name} took ${top.share}% of your spending`) };
  if (totals.spentChange !== null && totals.spentChange >= 25) return { mood: 'warning', text: say(tone, `Hmm, spending don climb ${totals.spentChange}% o`, `Spending is up ${totals.spentChange}%`) };
  if (totals.spentChange !== null && totals.spentChange <= -15) return { mood: 'celebrate', text: say(tone, `Ehen! You don cut spending by ${-totals.spentChange}%`, `Spending is down ${-totals.spentChange}%`) };
  if (totals.savingsRate !== null && totals.savingsRate >= 20) return { mood: 'celebrate', text: say(tone, `Ajo champion! You keep ${totals.savingsRate}% aside`, `You set aside ${totals.savingsRate}% of your income`) };
  return { mood: 'steady', text: say(tone, `Your money gist for ${period.label}`, `Your money story for ${period.label}`) };
}

function cashflowLine(tone: GistTone, facts: LifestyleFacts): string {
  const { earned, spent, net } = facts.totals;
  const label = facts.period.label;
  if (!earned.kobo) return say(tone, `${label[0]!.toUpperCase()}${label.slice(1)}, you spend ${spent.text} and no income show for your records yet.`,
    `You spent ${spent.text} ${label}, with no income recorded yet.`);
  const intro = say(tone, `For ${label}, you collect ${earned.text} and you spend ${spent.text}.`, `You earned ${earned.text} and spent ${spent.text} ${label}.`);
  if (net.kobo >= 0) return `${intro} ${say(tone, `${net.text} still dey your side. No let am waka!`, `That leaves ${net.text} on your side.`)}`;
  return `${intro} ${say(tone, `Wetin comot pass wetin enter by ${net.text.replace('-', '')}. E get as e be o.`, `You are ${net.text.replace('-', '')} short of your income.`)}`;
}

function rhythmLine(tone: GistTone, facts: LifestyleFacts): string | null {
  if (!facts.busiestDay || !facts.beats.includes('rhythm')) return null;
  const weekend = facts.weekendShare !== null && facts.weekendShare >= 40
    ? say(tone, ` Weekend na ${facts.weekendShare}% of the spending. Owambe spirit!`, ` Weekends take ${facts.weekendShare}% of spending.`) : '';
  return say(tone, `Your money dey waka pass on ${facts.busiestDay}s.`, `${facts.busiestDay} is your busiest spending day.`) + weekend;
}

function savingsLine(tone: GistTone, facts: LifestyleFacts): string | null {
  const { saved, savingsRate, earned } = facts.totals;
  if (saved.kobo > 0) return say(tone, `You put ${saved.text} for savings${savingsRate !== null ? `, ${savingsRate}% of wetin enter` : ''}. Correct!`,
    `You set aside ${saved.text}${savingsRate !== null ? `, ${savingsRate}% of your income` : ''}.`);
  if (earned.kobo > 0) return say(tone, 'Savings never show for this period o. Even small ajo fit help.', 'No savings were recorded for this period.');
  return null;
}

function historyLine(tone: GistTone, facts: LifestyleFacts, history: readonly BriefDigest[]): string | null {
  const last = history.find(item => item.scope === facts.scope && item.to < facts.period.to) ?? history.find(item => item.scope === facts.scope);
  if (!last || last.spentDirection === 'same') return null;
  const when = formatDate(last.createdAt.slice(0, 10));
  return last.spentDirection === 'up'
    ? say(tone, `Last gist on ${when}, spending na ${last.spent}. Now e don pass am by ${last.spentDifference}.`, `At your last check-in on ${when}, spending was ${last.spent}. You are now ${last.spentDifference} above that.`)
    : say(tone, `Last gist on ${when}, spending na ${last.spent}. Now you dey ${last.spentDifference} below am. Nice one!`, `At your last check-in on ${when}, spending was ${last.spent}. You are now ${last.spentDifference} below that.`);
}

function beatCaption(tone: GistTone, id: BeatId, facts: LifestyleFacts): string {
  const { totals, categories, months, merchants, plan } = facts;
  switch (id) {
    case 'cashflow': return totals.previousSpent.kobo
      ? say(tone, `${facts.previousPeriod.label[0]!.toUpperCase()}${facts.previousPeriod.label.slice(1)}, you spend ${totals.previousSpent.text}. This time na ${totals.spent.text}.`, `You spent ${totals.previousSpent.text} over ${facts.previousPeriod.label}, against ${totals.spent.text} now.`)
      : say(tone, `Daily average na ${totals.dailyAverage.text}.`, `You average ${totals.dailyAverage.text} a day.`);
    case 'categories': {
      const [first, second] = categories;
      return second ? say(tone, `${first!.name} (${first!.share}%) and ${second.name} (${second.share}%) dey lead the pack.`, `${first!.name} (${first!.share}%) and ${second.name} (${second.share}%) lead.`)
        : say(tone, `Na only ${first!.name} dey for here.`, `All spending went to ${first!.name}.`);
    }
    case 'trend': {
      const active = months.filter(point => point.spent.kobo > 0);
      const peak = [...active].sort((a, b) => b.spent.kobo - a.spent.kobo)[0];
      return peak ? say(tone, `${peak.label} na the heaviest month: ${peak.spent.text} comot.`, `${peak.label} was your heaviest month at ${peak.spent.text}.`) : say(tone, 'History still dey build.', 'History is still building.');
    }
    case 'rhythm': return rhythmLine(tone, facts) ?? '';
    case 'merchants': {
      const top = merchants[0]!;
      return say(tone, `${top.name} don see your face ${top.count} ${top.count === 1 ? 'time' : 'times'}, ${top.spent.text} total. Dem suppose dash you loyalty card!`,
        `${top.name} appears ${top.count} ${top.count === 1 ? 'time' : 'times'} for ${top.spent.text}.`);
    }
    case 'goals': return plan!.usedShare >= 100
      ? say(tone, `Budget don burst: you don use ${plan!.usedShare}% of ${plan!.budget.text}.`, `You have used ${plan!.usedShare}% of your ${plan!.budget.text} budget.`)
      : say(tone, `You don use ${plan!.usedShare}% of your ${plan!.budget.text} budget. ${plan!.dailyLeft.text} a day remain for ${plan!.daysLeft} days.`,
        `${plan!.usedShare}% of your ${plan!.budget.text} budget is used, leaving ${plan!.dailyLeft.text} a day for ${plan!.daysLeft} days.`);
  }
}

function tips(tone: GistTone, facts: LifestyleFacts): StoryTip[] {
  const out: StoryTip[] = [];
  const top = facts.categories.find(entry => ['Food', 'Shopping', 'Transport', 'Betting', 'Data & airtime', 'Other'].includes(entry.name));
  if (facts.plan && facts.plan.usedShare < 100) out.push({ title: say(tone, 'Hold the daily line', 'Stick to the daily amount'), body: say(tone, `Try keep spending around ${facts.plan.dailyLeft.text} a day until this plan end.`, `Keep spending near ${facts.plan.dailyLeft.text} a day until this plan ends.`) });
  if (top && top.share >= 20) out.push({ title: say(tone, `Set ${top.name} budget`, `Budget for ${top.name}`), body: say(tone, `${top.name} na ${top.share}% of your spending. Put limit for am inside Plan so e no go run pass.`, `${top.name} is ${top.share}% of spending. A limit in Plan keeps it in check.`) });
  if (!facts.totals.saved.kobo && facts.totals.earned.kobo > 0) out.push({ title: say(tone, 'Pay yourself first', 'Pay yourself first'), body: say(tone, 'Once money land, move small piece go savings before you start to spend.', 'Move a small amount to savings as soon as income arrives.') });
  if (facts.coverage.unresolvedCount) out.push({ title: say(tone, 'Finish the gist', 'Complete your records'), body: say(tone, `${facts.coverage.unresolvedCount} transactions never get description. Describe them for Activity make the story complete.`, `Describe ${facts.coverage.unresolvedCount} unlabelled ${facts.coverage.unresolvedCount === 1 ? 'transaction' : 'transactions'} in Activity for a complete picture.`) });
  return out.slice(0, 3);
}

export function offlineStory(facts: LifestyleFacts, tone: GistTone, history: readonly BriefDigest[] = []): Story {
  const head = headline(tone, facts);
  if (!facts.totals.spent.kobo && !facts.totals.earned.kobo) {
    return { headline: head.text, mood: head.mood, beats: [], tips: tips(tone, facts), paragraphs: [say(tone,
      `Nothing show for ${facts.period.label} yet. Connect Gmail, import statement or add transaction, then I go run the full gist for you.`,
      `No activity is recorded for ${facts.period.label}. Connect Gmail, import a statement or add a transaction to get your story.`)] };
  }
  const top = facts.categories[0];
  const key = `${facts.scope}:${facts.period.from}:${tone}`;
  const opener = say(tone, pick(['Make I give you the gist.', 'Sit down, make I tell you wetin happen.', 'See your money matter for here.'], key), '');
  const first = [opener, cashflowLine(tone, facts)].filter(Boolean).join(' ');
  const second = top ? [categoryLine(tone, top, facts.period.label), changeLine(tone, top, facts.previousPeriod.label)].filter(Boolean).join(' ') : null;
  const third = [rhythmLine(tone, facts), savingsLine(tone, facts), historyLine(tone, facts, history)].filter(Boolean).join(' ');
  const beats: StoryBeat[] = facts.beats.map(id => ({ id, title: beatTitle(id), caption: beatCaption(tone, id, facts) })).filter(beat => beat.caption);
  return { headline: head.text, mood: head.mood, paragraphs: [first, second, third].filter((part): part is string => !!part), beats, tips: tips(tone, facts) };
}

/** Offline answers for the chat when AI is off or unreachable. */
export function offlineReply(question: string, facts: LifestyleFacts, tone: GistTone): string {
  const q = question.toLowerCase();
  const { totals, categories, plan } = facts;
  const label = facts.period.label;
  const category = categories.find(entry => q.includes(entry.name.toLowerCase()) || (entry.name === 'Food' && /chop|eat|food/.test(q)) || (entry.name === 'Transport' && /transport|bolt|uber|okada|keke|danfo/.test(q)));
  if (category) {
    const change = category.change === null ? '' : say(tone, ` Compared to ${facts.previousPeriod.label}, e ${category.change >= 0 ? 'rise' : 'drop'} ${Math.abs(category.change)}%.`, ` That is ${category.change >= 0 ? 'up' : 'down'} ${Math.abs(category.change)}% on ${facts.previousPeriod.label}.`);
    return say(tone, `${category.name}: ${category.spent.text} ${label}, ${category.count} payments, ${category.share}% of all your spending.`, `${category.name}: ${category.spent.text} ${label} over ${category.count} payments, ${category.share}% of spending.`) + change;
  }
  if (/sav|ajo|keep/.test(q)) return savingsLine(tone, facts) ?? say(tone, 'No income record yet, so I no fit talk savings.', 'No income is recorded yet, so savings can’t be measured.');
  if (/earn|income|salary|collect|enter/.test(q)) return say(tone, `You collect ${totals.earned.text} ${label}. ${facts.previousPeriod.label[0]!.toUpperCase()}${facts.previousPeriod.label.slice(1)} na ${totals.previousEarned.text}.`, `You earned ${totals.earned.text} ${label}, against ${totals.previousEarned.text} over ${facts.previousPeriod.label}.`);
  if (/budget|plan|afford|daily|remain|left/.test(q)) return plan
    ? say(tone, `You don use ${plan.usedShare}% of your ${plan.budget.text} budget. ${plan.dailyLeft.text} a day remain for ${plan.daysLeft} days.`, `${plan.usedShare}% of your ${plan.budget.text} budget is used. ${plan.dailyLeft.text} a day is left for ${plan.daysLeft} days.`)
    : say(tone, 'You never set budget plan. Go Plan tab make we set one together.', 'You have no active plan. Create one in Plan to track daily room.');
  if (/day|weekend|when/.test(q)) return rhythmLine(tone, facts) ?? say(tone, 'Transactions never reach to see your pattern.', 'There are not enough transactions to see a pattern yet.');
  if (/merchant|place|spot|regular|brand|shop at/.test(q)) return facts.merchants.length
    ? facts.merchants.slice(0, 3).map(entry => `${entry.name}: ${entry.spent.text} (${entry.count}×)`).join('\n')
    : say(tone, 'I never see popular brand for your records yet.', 'No well-known merchants were recognised yet.');
  if (/compare|last|before|trend|month/.test(q)) return beatCaption(tone, 'cashflow', facts) + (facts.beats.includes('trend') ? ` ${beatCaption(tone, 'trend', facts)}` : '');
  if (/spend|spent|money|go|waka|much/.test(q)) return categories.length
    ? say(tone, `You spend ${totals.spent.text} ${label}. Top three: `, `You spent ${totals.spent.text} ${label}. Top three: `) + categories.slice(0, 3).map(entry => `${entry.name} ${entry.spent.text}`).join(', ') + '.'
    : say(tone, `You spend ${totals.spent.text} ${label}.`, `You spent ${totals.spent.text} ${label}.`);
  return say(tone, 'Ask me things like "How much I spend on food?", "Where my money dey go?", "Compare am with last month" or "How my budget dey?"',
    'Try "How much did I spend on food?", "Where is my money going?", "Compare with last month" or "How is my budget?"');
}
