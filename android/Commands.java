package com.mh1435.yume;

import java.time.OffsetDateTime;
import java.util.regex.*;
import org.json.*;

final class Commands {
    static JSONObject parse(String input)throws JSONException {
        String command=input.replaceFirst("(?i)^(?:please |can you |could you )","").trim();
        Matcher m=Pattern.compile("(?i)^(?:add (?:a )?task|new task|add to my tasks)[: ]+(.+)$").matcher(command);
        if(m.matches())return new JSONObject().put("action","task").put("text",m.group(1));
        m=Pattern.compile("(?i)^(?:set |start )?(?:a )?(?:focus )?timer (?:for )?(\\d{1,4}) (?:minutes?|mins?)$").matcher(command);
        if(m.matches())return new JSONObject().put("action","timer").put("minutes",Integer.parseInt(m.group(1)));
        m=Pattern.compile("(?i)^remind me in (\\d{1,4}) (minutes?|mins?|hours?) (?:to )?(.+)$").matcher(command);
        if(m.matches()){
            int minutes=Integer.parseInt(m.group(1))*(m.group(2).matches("(?i)hours?")?60:1);
            return new JSONObject().put("action","reminder").put("text",m.group(3))
                .put("at",OffsetDateTime.now().plusMinutes(minutes).toString());
        }
        m=Pattern.compile("(?i)^(?:wake me|set (?:an )?alarm) (?:at |for )?(\\d{1,2})(?::([0-5]\\d))? ?(am|pm)?$").matcher(command);
        if(m.matches()){
            int h=Integer.parseInt(m.group(1));
            if(m.group(3)!=null){
                if(h<1||h>12)return null;
                h=h%12+(m.group(3).equalsIgnoreCase("pm")?12:0);
            }else if(m.group(2)==null&&h<=12)return null;
            return new JSONObject().put("action","alarm").put("hour",h)
                .put("minute",m.group(2)==null?0:Integer.parseInt(m.group(2)));
        }
        return null;
    }
}
