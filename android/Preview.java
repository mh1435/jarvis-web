package com.mh1435.yume;

import android.app.*;
import android.webkit.*;
import android.widget.Toast;
import android.net.Uri;
import java.io.*;
import java.util.*;

final class Preview {
    static void open(Activity owner,Project project,String active){
        String entry=active.toLowerCase(Locale.ROOT).matches(".*\\.html?")?active:"index.html";
        if(!project.files.containsKey(entry)){
            Toast.makeText(owner,"Choose an HTML file or add index.html.",Toast.LENGTH_LONG).show();return;
        }
        WebView web=new WebView(owner);
        WebSettings settings=web.getSettings();
        settings.setAllowFileAccess(false);settings.setAllowContentAccess(false);
        settings.setBlockNetworkLoads(true);settings.setJavaScriptEnabled(true);
        settings.setGeolocationEnabled(false);
        web.setWebViewClient(new WebViewClient(){
            public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest r){return true;}
            public WebResourceResponse shouldInterceptRequest(WebView w,WebResourceRequest r){
                Uri u=r.getUrl();
                String path=u.getPath();
                byte[] bytes=null;
                if("https".equals(u.getScheme())&&"kairo.invalid".equals(u.getAuthority())&&path!=null&&path.startsWith("/"))
                    bytes=project.files.get(path.substring(1));
                if(bytes==null)return new WebResourceResponse("text/plain","UTF-8",404,"Missing",null,null);
                String ext=path.substring(path.lastIndexOf('.')+1).toLowerCase(Locale.ROOT);
                String type=MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
                if(ext.equals("js")||ext.equals("mjs"))type="text/javascript";
                if(ext.equals("html")||ext.equals("htm"))type="text/html";
                Map<String,String> headers=new HashMap<>();
                headers.put("Content-Security-Policy","default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; form-action 'none'; base-uri 'none'");
                return new WebResourceResponse(type==null?"application/octet-stream":type,"UTF-8",200,"OK",headers,new ByteArrayInputStream(bytes));
            }
        });
        AlertDialog dialog=new AlertDialog.Builder(owner).setTitle("Kairo preview").setView(web).setPositiveButton("Close",null).create();
        dialog.setOnDismissListener(d->{web.stopLoading();web.destroy();});
        dialog.show();dialog.getWindow().setLayout(-1,-1);
        web.loadUrl("https://kairo.invalid/"+Uri.encode(entry,"/"));
    }
}
