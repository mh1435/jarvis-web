package com.mh1435.yume;

import java.net.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import org.json.*;

final class Brain {
    static JSONObject message(String role,String content)throws JSONException{
        return new JSONObject().put("role",role).put("content",content);
    }
    static JSONObject ask(String key,JSONArray messages)throws Exception{
        HttpURLConnection c=(HttpURLConnection)new URL("https://api.groq.com/openai/v1/chat/completions").openConnection();
        c.setConnectTimeout(15000);c.setReadTimeout(90000);c.setInstanceFollowRedirects(false);
        c.setRequestMethod("POST");c.setDoOutput(true);c.setRequestProperty("Authorization","Bearer "+key);
        c.setRequestProperty("Content-Type","application/json");
        JSONObject body=new JSONObject().put("model","openai/gpt-oss-120b").put("messages",messages)
            .put("response_format",new JSONObject().put("type","json_object")).put("max_completion_tokens",12000);
        try{
            try(OutputStream out=c.getOutputStream()){out.write(body.toString().getBytes(StandardCharsets.UTF_8));}
            int status=c.getResponseCode();
            if(status!=200)throw new IOException(status==401?"Check your Groq key in Setup.":"Groq returned "+status+". Try again or shorten the request.");
            try(InputStream in=c.getInputStream()){
                JSONObject response=new JSONObject(new String(Project.read(in,2000000),StandardCharsets.UTF_8));
                JSONObject choice=response.getJSONArray("choices").getJSONObject(0);
                if("length".equals(choice.optString("finish_reason")))throw new IOException("Response too long. Request a smaller change.");
                return new JSONObject(choice.getJSONObject("message").getString("content"));
            }
        }finally{c.disconnect();}
    }
}
