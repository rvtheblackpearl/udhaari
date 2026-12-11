package actions

import (
	"cmp"
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"

	"go.laravel.com/date"

	"app/models"
	"app/services"
)

// MaxQuestion caps the length of an "Ask your ledger" question.
const MaxQuestion = 300

// AskSpec is the only thing the AI produces: a small, structured description of the
// question. The AI never sees the ledger and never writes queries; Answer runs the
// spec against the user's own data.
type AskSpec struct {
	Intent       string   `json:"intent"`
	People       []string `json:"people"`
	Type         string   `json:"type"`
	From         string   `json:"from"`
	To           string   `json:"to"`
	NoteContains string   `json:"note_contains"`
	Limit        int      `json:"limit"`
}

// Intents the spec may use.
var askIntents = []string{"total", "count", "list", "balance", "top_owed", "top_owing", "oldest_pending", "overdue", "unsupported"}

// PersonAnswer is one person in an answer, with a short line about them.
type PersonAnswer struct {
	ID           int64  `json:"id"`
	Name         string `json:"name"`
	BalancePaise int64  `json:"balance_paise"`
	Detail       string `json:"detail"`
}

// AskAnswer is what the apps show: a sentence, plus the entries or people behind it.
type AskAnswer struct {
	Answer    string         `json:"answer"`
	Intent    string         `json:"intent"`
	Entries   []models.Entry `json:"entries"`
	People    []PersonAnswer `json:"people"`
	Unmatched []string       `json:"unmatched"`
	Provider  string         `json:"provider"`
}

// Ask turns a question into an AskSpec with the configured LLM, then answers it.
func Ask(ctx context.Context, user *models.User, question string) (AskAnswer, error) {
	today := date.Today(ctx)

	result, err := services.From(ctx).LLM.JSON(ctx, askPrompt(today), "<question>\n"+question+"\n</question>")
	if err != nil {
		return AskAnswer{}, err
	}
	var spec AskSpec
	text := result.Text
	if start, end := strings.Index(text, "{"), strings.LastIndex(text, "}"); start >= 0 && end > start {
		text = text[start : end+1]
	}
	if err := json.Unmarshal([]byte(text), &spec); err != nil {
		return AskAnswer{}, fmt.Errorf("llm %s returned unreadable JSON: %w", result.Provider, err)
	}

	answer, err := Answer(ctx, user, spec, today)
	answer.Provider = result.Provider
	return answer, err
}

// Answer runs spec against the user's ledger. Every query is scoped to the user.
func Answer(ctx context.Context, user *models.User, spec AskSpec, today date.Date) (AskAnswer, error) {
	spec.Intent = strings.ToLower(strings.TrimSpace(spec.Intent))
	if !slices.Contains(askIntents, spec.Intent) {
		spec.Intent = "unsupported"
	}
	if spec.Type != "gave" && spec.Type != "got" {
		spec.Type = ""
	}
	spec.Limit = min(max(spec.Limit, 0), 20)
	if spec.Limit == 0 {
		spec.Limit = 5
	}
	from, hasFrom := parseDay(spec.From)
	to, hasTo := parseDay(spec.To)

	out := AskAnswer{Intent: spec.Intent, Entries: []models.Entry{}, People: []PersonAnswer{}, Unmatched: []string{}}
	if spec.Intent == "unsupported" {
		out.Answer = `I can only answer questions about your ledger, like "How much does Rahul owe me?" or "What did I give Amit last month?"`
		return out, nil
	}

	contacts, err := models.ContactsOf(user).Get(ctx)
	if err != nil {
		return out, err
	}
	if err := WithBalances(ctx, user, contacts); err != nil {
		return out, err
	}
	byID := make(map[int64]models.Contact, len(contacts))
	for _, c := range contacts {
		byID[c.ID] = c
	}

	// Resolve the names in the question to the user's people.
	var matched []models.Contact
	for _, name := range spec.People {
		name = strings.TrimSpace(name)
		if name == "" {
			continue
		}
		if c, ok := bestMatch(name, contacts); ok {
			if !slices.ContainsFunc(matched, func(m models.Contact) bool { return m.ID == c.ID }) {
				matched = append(matched, c)
			}
		} else {
			out.Unmatched = append(out.Unmatched, name)
		}
	}
	if len(spec.People) > 0 && len(matched) == 0 {
		out.Answer = fmt.Sprintf("I couldn't find %s in your people.", quoteList(out.Unmatched))
		return out, nil
	}
	ids := make([]int64, len(matched))
	for i, c := range matched {
		ids[i] = c.ID
	}
	who := ""
	if len(matched) > 0 {
		who = joinNames(matched)
	}
	period := describePeriod(from, hasFrom, to, hasTo)

	switch spec.Intent {
	case "total", "count", "list":
		q := models.EntriesOf(user).OrderByDesc("entry_date").OrderByDesc("id")
		if len(ids) > 0 {
			q = q.WhereIn("contact_id", ids)
		}
		if spec.Type != "" {
			q = q.WhereEq("type", spec.Type)
		}
		if hasFrom {
			q = q.WhereGe("entry_date", from)
		}
		if hasTo {
			q = q.WhereLe("entry_date", to)
		}
		if note := strings.TrimSpace(spec.NoteContains); note != "" {
			q = q.WhereLike("note", "%"+escapeLikeText(note)+"%", false)
		}
		entries, err := q.Get(ctx)
		if err != nil {
			return out, err
		}
		for i := range entries {
			entries[i].ContactName = byID[entries[i].ContactID].Name
		}
		var gave, got int64
		for _, e := range entries {
			if e.Type == models.Gave {
				gave += e.AmountPaise
			} else {
				got += e.AmountPaise
			}
		}
		about := strings.TrimSpace(strings.Join([]string{withWho(who), period, noteText(spec.NoteContains)}, " "))
		switch {
		case len(entries) == 0:
			out.Answer = "No entries found" + prefixSpace(about) + "."
		case spec.Intent == "count":
			out.Answer = fmt.Sprintf("%d %s%s.", len(entries), plural(len(entries), "entry", "entries"), prefixSpace(about))
		case spec.Type == "gave":
			out.Answer = fmt.Sprintf("You gave %s%s, in %d %s.", FormatPaise(gave), prefixSpace(about), len(entries), plural(len(entries), "entry", "entries"))
		case spec.Type == "got":
			out.Answer = fmt.Sprintf("You got %s%s, in %d %s.", FormatPaise(got), prefixSpace(about), len(entries), plural(len(entries), "entry", "entries"))
		default:
			out.Answer = fmt.Sprintf("You gave %s and got %s%s.", FormatPaise(gave), FormatPaise(got), prefixSpace(about))
		}
		out.Entries = entries[:min(len(entries), max(spec.Limit, 10))]

	case "balance":
		if len(matched) == 0 {
			var toGet, toGive int64
			for _, c := range contacts {
				if c.BalancePaise > 0 {
					toGet += c.BalancePaise
				} else {
					toGive -= c.BalancePaise
				}
			}
			out.Answer = fmt.Sprintf("You will get %s and give %s in total, so your net balance is %s%s.",
				FormatPaise(toGet), FormatPaise(toGive), signOf(toGet-toGive), FormatPaise(abs(toGet-toGive)))
			break
		}
		lines := make([]string, 0, len(matched))
		for _, c := range matched {
			lines = append(lines, balanceSentence(c))
			out.People = append(out.People, PersonAnswer{ID: c.ID, Name: c.Name, BalancePaise: c.BalancePaise, Detail: balanceSentence(c)})
		}
		out.Answer = strings.Join(lines, " ")

	case "top_owed", "top_owing":
		owed := spec.Intent == "top_owed"
		list := slices.DeleteFunc(slices.Clone(contacts), func(c models.Contact) bool {
			return (owed && c.BalancePaise <= 0) || (!owed && c.BalancePaise >= 0)
		})
		slices.SortFunc(list, func(a, b models.Contact) int { return cmp.Compare(abs(b.BalancePaise), abs(a.BalancePaise)) })
		list = list[:min(len(list), spec.Limit)]
		for _, c := range list {
			out.People = append(out.People, PersonAnswer{ID: c.ID, Name: c.Name, BalancePaise: c.BalancePaise, Detail: balanceSentence(c)})
		}
		switch {
		case len(list) == 0 && owed:
			out.Answer = "Nobody owes you anything right now."
		case len(list) == 0:
			out.Answer = "You don't owe anyone right now."
		case owed:
			out.Answer = fmt.Sprintf("%s owes you the most: %s.", list[0].Name, FormatPaise(list[0].BalancePaise))
		default:
			out.Answer = fmt.Sprintf("You owe %s the most: %s.", list[0].Name, FormatPaise(-list[0].BalancePaise))
		}

	case "oldest_pending", "overdue":
		entries, err := models.EntriesOf(user).WhereEq("type", "gave").OrderBy("entry_date").Get(ctx)
		if err != nil {
			return out, err
		}
		type pending struct {
			c    models.Contact
			day  date.Date
			days int
		}
		seen := map[int64]bool{}
		var list []pending
		for _, e := range entries {
			c := byID[e.ContactID]
			if seen[c.ID] || c.BalancePaise <= 0 || (len(ids) > 0 && !slices.Contains(ids, c.ID)) {
				continue
			}
			day := e.EntryDate
			if spec.Intent == "overdue" {
				if e.DueDate == nil || !e.DueDate.Before(today) {
					continue
				}
				day = *e.DueDate
			}
			seen[c.ID] = true
			list = append(list, pending{c, day, daysBetween(day, today)})
		}
		slices.SortStableFunc(list, func(a, b pending) int { return cmp.Compare(b.days, a.days) })
		list = list[:min(len(list), spec.Limit)]
		for _, p := range list {
			detail := fmt.Sprintf("Owes you %s, pending since %s (%d days).", FormatPaise(p.c.BalancePaise), p.day.Format("2 Jan 2006"), p.days)
			if spec.Intent == "overdue" {
				detail = fmt.Sprintf("Owes you %s, due %s: %d days overdue.", FormatPaise(p.c.BalancePaise), p.day.Format("2 Jan 2006"), p.days)
			}
			out.People = append(out.People, PersonAnswer{ID: p.c.ID, Name: p.c.Name, BalancePaise: p.c.BalancePaise, Detail: detail})
		}
		switch {
		case len(list) == 0 && spec.Intent == "overdue":
			out.Answer = "Nothing is overdue. 🎉"
		case len(list) == 0:
			out.Answer = "Nobody owes you anything right now."
		case spec.Intent == "overdue":
			out.Answer = fmt.Sprintf("%d %s overdue. The longest is %s: %d days.", len(list), plural(len(list), "person is", "people are"), list[0].c.Name, list[0].days)
		default:
			out.Answer = fmt.Sprintf("%s has owed you the longest: %s since %s (%d days).", list[0].c.Name, FormatPaise(list[0].c.BalancePaise), list[0].day.Format("2 Jan 2006"), list[0].days)
		}
	}

	if len(out.Unmatched) > 0 {
		out.Answer += fmt.Sprintf(" (I couldn't find %s.)", quoteList(out.Unmatched))
	}
	return out, nil
}

func bestMatch(name string, contacts []models.Contact) (models.Contact, bool) {
	key := nameKey(name)
	var best models.Contact
	bestScore := 0.0
	for _, c := range contacts {
		other := nameKey(c.Name)
		if other == key {
			return c, true
		}
		if s := nameSimilarity(key, other); s > bestScore {
			best, bestScore = c, s
		}
	}
	return best, bestScore >= 0.8
}

func balanceSentence(c models.Contact) string {
	switch {
	case c.BalancePaise > 0:
		return fmt.Sprintf("%s owes you %s.", c.Name, FormatPaise(c.BalancePaise))
	case c.BalancePaise < 0:
		return fmt.Sprintf("You owe %s %s.", c.Name, FormatPaise(-c.BalancePaise))
	}
	return fmt.Sprintf("You and %s are settled.", c.Name)
}

func parseDay(s string) (date.Date, bool) {
	d, err := date.Parse(strings.TrimSpace(s))
	return d, err == nil
}

func describePeriod(from date.Date, hasFrom bool, to date.Date, hasTo bool) string {
	switch {
	case hasFrom && hasTo:
		return "between " + from.Format("2 Jan 2006") + " and " + to.Format("2 Jan 2006")
	case hasFrom:
		return "since " + from.Format("2 Jan 2006")
	case hasTo:
		return "until " + to.Format("2 Jan 2006")
	}
	return ""
}

func daysBetween(from, to date.Date) int {
	a, errA := time.Parse(time.DateOnly, from.String())
	b, errB := time.Parse(time.DateOnly, to.String())
	if errA != nil || errB != nil {
		return 0
	}
	return int(b.Sub(a).Hours() / 24)
}

func joinNames(cs []models.Contact) string {
	names := make([]string, len(cs))
	for i, c := range cs {
		names[i] = c.Name
	}
	if len(names) == 1 {
		return names[0]
	}
	return strings.Join(names[:len(names)-1], ", ") + " and " + names[len(names)-1]
}

func quoteList(names []string) string {
	q := make([]string, len(names))
	for i, n := range names {
		q[i] = strconv.Quote(n)
	}
	return strings.Join(q, ", ")
}

func withWho(who string) string {
	if who == "" {
		return ""
	}
	return "with " + who
}

func noteText(note string) string {
	if strings.TrimSpace(note) == "" {
		return ""
	}
	return "for " + strconv.Quote(strings.TrimSpace(note))
}

func prefixSpace(s string) string {
	s = strings.Join(strings.Fields(s), " ")
	if s == "" {
		return ""
	}
	return " " + s
}

func plural(n int, one, many string) string {
	if n == 1 {
		return one
	}
	return many
}

func signOf(n int64) string {
	switch {
	case n > 0:
		return "+"
	case n < 0:
		return "−"
	}
	return ""
}

func abs(n int64) int64 {
	if n < 0 {
		return -n
	}
	return n
}

func escapeLikeText(s string) string {
	return strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(s)
}

// FormatPaise formats paise as Indian rupees: 15000050 → "₹1,50,000.50", 150000 → "₹1,500".
func FormatPaise(paise int64) string {
	paise = abs(paise)
	rupees, rest := paise/100, paise%100
	digits := strconv.FormatInt(rupees, 10)
	if len(digits) > 3 {
		head, tail := digits[:len(digits)-3], digits[len(digits)-3:]
		var groups []string
		for len(head) > 2 {
			groups = append([]string{head[len(head)-2:]}, groups...)
			head = head[:len(head)-2]
		}
		groups = append([]string{head}, groups...)
		digits = strings.Join(groups, ",") + "," + tail
	}
	if rest == 0 {
		return "₹" + digits
	}
	return fmt.Sprintf("₹%s.%02d", digits, rest)
}

func askPrompt(today date.Date) string {
	return `You turn a question about a personal money ledger (Udhaari, India) into JSON. Today is ` + today.String() + ` (` + today.Format("Monday") + `).

Reply with ONE JSON object and nothing else:
{"intent": "...", "people": [], "type": "", "from": "", "to": "", "note_contains": "", "limit": 0}

intent, pick one:
- "total": how much money (e.g. "how much did I give Rahul", "Amit ne kitna diya")
- "count": how many entries / times
- "list": show entries ("show my entries with Neha this month")
- "balance": who owes whom now ("does Rahul owe me", "mujhe kitne paise lene hain", net balance)
- "top_owed": who owes me the most / biggest debtors
- "top_owing": whom I owe the most
- "oldest_pending": who has owed me the longest
- "overdue": who is late / past the due date
- "unsupported": anything not about this ledger (weather, jokes, advice, other people's data)

people: names exactly as written in the question (e.g. ["Rahul"]); [] if none.
type: "gave" = money I gave / lent / paid for someone; "got" = money I received / borrowed / was paid back; "" = both or unclear.
from / to: YYYY-MM-DD or "". "since June" = the most recent June 1 that is not in the future. "last month" = first to last day of the previous month. "this year" = Jan 1 of this year. "yesterday" = today minus one day.
note_contains: a word to search in notes only if the question names a purpose ("for petrol" -> "petrol"); else "".
limit: a number only if the question asks for one ("top 3"); else 0.

The question may be in English, Hindi or Hinglish. Never invent amounts or names.`
}
