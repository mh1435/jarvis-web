package com.mh1435.yume;

import java.io.*;
import java.util.*;
import java.util.zip.*;
import org.xmlpull.v1.*;

final class Documents {
    static boolean supported(String name) {
        return name.toLowerCase(Locale.ROOT).matches(".*\\.(docx|xlsx|pptx|odt|ods|odp)");
    }

    // Only read visible document parts. No macros, relationships or external references.
    static byte[] extract(byte[] bytes) throws Exception {
        StringBuilder text=new StringBuilder();
        int remaining=24*1024*1024, count=0;
        try(ZipInputStream zip=new ZipInputStream(new ByteArrayInputStream(bytes))){
            ZipEntry entry;
            while((entry=zip.getNextEntry())!=null){
                if(++count>1500)throw new IOException("Too many document sections");
                byte[] xml=Project.read(zip,remaining);
                remaining-=xml.length;
                String path=entry.getName();
                if(!path.matches("word/document.xml|ppt/slides/slide[0-9]+.xml|xl/(sharedStrings|worksheets/sheet[0-9]+).xml|content.xml"))continue;
                XmlPullParser parser=android.util.Xml.newPullParser();
                parser.setFeature(XmlPullParser.FEATURE_PROCESS_DOCDECL,false);
                parser.setInput(new ByteArrayInputStream(xml),null);
                text.append("\n").append(path).append("\n");
                while(parser.next()!=XmlPullParser.END_DOCUMENT){
                    if(parser.getEventType()==XmlPullParser.TEXT&&!parser.isWhitespace())text.append(parser.getText()).append(' ');
                    if(parser.getEventType()==XmlPullParser.END_TAG&&
                        Arrays.asList("p","row","tr","si","table-row").contains(parser.getName()))text.append('\n');
                    if(text.length()>95000)throw new IOException("Document text too long");
                }
            }
        }
        if(text.length()==0)throw new IOException("No document text found");
        return text.toString().getBytes("UTF-8");
    }
}
