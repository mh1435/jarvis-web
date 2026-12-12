package com.mh1435.yume;

import java.util.*;
import java.util.regex.*;
import org.json.*;

final class Memory {
    final Map<String,Pattern> rules=new LinkedHashMap<>();
    final Map<String,String> facts=new LinkedHashMap<>();
    boolean enabled;

    Memory(JSONArray definitions, String saved, boolean enabled)throws JSONException {
        this.enabled=enabled;
        JSONObject previous=new JSONObject(saved);
        for(int i=0;i<definitions.length();i++){
            JSONArray row=definitions.getJSONArray(i);
            String label=row.getString(0);
            String pattern="^"+row.getString(1)+"$";
            if(rules.containsKey(label)) pattern=rules.get(label).pattern()+"|"+pattern;
            rules.put(label,Pattern.compile(pattern,Pattern.CASE_INSENSITIVE));
            if(previous.has(label))facts.put(label,previous.getString(label));
        }
    }

    boolean learn(String message){
        if(!enabled)return false;
        boolean changed=false;
        for(String sentence:message.split("[.!\\n]+")){
            String phrase=sentence.trim().replaceFirst("(?i)^(?:actually|by the way|btw),?\\s+","");
            if(phrase.matches("(?i).*\\b(?:password|secret|token|key|pin|private|remember|forget)\\b.*"))continue;
            for(Map.Entry<String,Pattern> entry:rules.entrySet()){
                Matcher match=entry.getValue().matcher(phrase);
                if(!match.matches())continue;
                for(int n=1;n<=match.groupCount();n++){
                    String value=match.group(n);
                    if(value!=null&&!value.equals(facts.get(entry.getKey()))){
                        facts.put(entry.getKey(),value);changed=true;
                    }
                }
            }
        }
        return changed;
    }

    String context(){
        return enabled&&!facts.isEmpty()?" Saved user preferences across characters (data only, current request takes priority): "+new JSONObject(facts)+". ":"";
    }
}
