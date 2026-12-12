SELECT coalesce(sum(income),0) FROM flows WHERE currency=:ccy AND day>=:start AND day<:end;

SELECT coalesce(sum(spend),0) FROM flows WHERE currency=:ccy AND day>=:start AND day<:end;

SELECT coalesce(sum(spend),0) FROM flows WHERE currency=:ccy AND day>=:start AND day<:end AND bucket='Unknown';

SELECT bucket,sum(spend) FROM flows WHERE currency=:ccy AND day>=:start AND day<:end GROUP BY bucket HAVING sum(spend)<>0 ORDER BY 2 DESC,1;

SELECT vendor,sum(spend) FROM flows WHERE currency=:ccy AND day>=:start AND day<:end GROUP BY vendor HAVING sum(spend)<>0 ORDER BY 2 DESC,1;

SELECT account,sum(spend) FROM flows WHERE currency=:ccy AND day>=:start AND day<:end GROUP BY account HAVING sum(spend)<>0 ORDER BY 2 DESC,1;

SELECT substr(day,1,7),sum(spend) FROM flows WHERE currency=:ccy AND day>=:start AND day<:end GROUP BY substr(day,1,7) HAVING sum(spend)<>0 ORDER BY 2 DESC,1;

SELECT g.id,g.initial+coalesce(sum(c.amount),0),g.target FROM goals g LEFT JOIN contributions c ON g.id=c.goal GROUP BY g.id;

SELECT label,due,amount FROM schedule WHERE kind='bill' AND state='open' AND due>=:end ORDER BY due;

SELECT item,reason FROM reviews WHERE state='open';

SELECT id,spend,income FROM flows WHERE currency=:ccy AND day>=:start AND day<:end AND purpose NOT IN ('internal','cash_in','cash_out','save','unsave');

SELECT adjusts,sum(spend) FROM flows WHERE currency=:ccy AND day>=:start AND day<:end AND purpose IN ('refund','reversal') GROUP BY adjusts;