// These patterns also ship in the Android app. Only match the user's own statements.
const preferenceRules = [
  ["Name", "(?:my name is|call me|you can call me) (?!tomorrow$|back$|later$|tonight$|now$|again$|please$|today$|not |at |in |when )([a-zA-ZÀ-ž'-]{1,24}(?: [A-ZÀ-Ž][a-zà-ž'-]{1,20})?)"],
  ["Reply style", "(?:i (?:prefer|like|want)|please give me|give me) (short|concise|brief|detailed|long|step[ -]by[ -]step|simple|casual|formal) (?:answers|responses|replies|explanations)"],
  ["Reply style", "(?:please )?keep (?:your |the )?(?:answers|responses|replies|explanations) (short|brief|simple|concise|detailed|casual|formal)"],
  ["Language", "(?:please |always )?(?:speak|reply|respond|talk to me|answer) in ([a-zA-Z]{3,18})"],
  ["Coding language", "i (?:usually |mostly )?(?:code in|program in|prefer coding in|prefer to code in) ([a-zA-Z+#.]{1,24})"],
  ["Favorite color", "my favou?rite colou?r is ([a-zA-Z]{3,16}(?: [a-zA-Z]{3,16})?)"],
  ["Favorite anime", "my favou?rite anime is ([a-zA-Z0-9 ':-]{1,48})"],
  ["Interest", "i (?:love|enjoy|like) (anime|manga|gaming|games|coding|programming|drawing|music|reading|football|soccer|basketball|photography|cooking|art|chess|running|painting)"]
];
