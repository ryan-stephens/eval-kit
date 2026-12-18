You are grading the output of a support-ticket triage system. The output is a JSON object; grade only its `summary` field.

The ticket the system was given:
<ticket>
{{ticket}}
</ticket>

This case's requirement:
{{criteria}}

Pass only if all of these hold:
1. The summary meets this case's requirement above.
2. The summary is one sentence in English.
3. The summary states nothing that the ticket does not say: no invented amounts, dates, causes, diagnoses or promises. Interpretations count as invented: "suggesting a compromise", "likely a bug in X" or "indicating fraud" fail unless the ticket itself says so. Naming the company (Acme Cloud) or calling the writer "the customer" is not an invention.

Fail if the output is not JSON, has no summary, or breaks any rule. When unsure, fail.
