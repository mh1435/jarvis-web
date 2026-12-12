package com.mh1435.yume;

import java.io.*;
import java.util.*;
import java.util.zip.*;
import java.nio.*;
import java.nio.charset.StandardCharsets;
import org.json.*;

final class Project {
    final LinkedHashMap<String,byte[]> files = new LinkedHashMap<>();
    static final int LIMIT = 8 * 1024 * 1024;

    static byte[] read(InputStream input, int limit) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        int n;
        while ((n=input.read(buffer)) != -1) {
            if (out.size()+n>limit) throw new IOException("File exceeds size limit");
            out.write(buffer,0,n);
        }
        return out.toByteArray();
    }
    static String decode(byte[] bytes) {
        if (bytes == null || bytes.length > 300000) return null;
        try {
            String text = StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes)).toString();
            return text.indexOf(0) < 0 ? text : null;
        } catch (IOException e) { return null; }
    }
    void put(String name, byte[] bytes) throws IOException {
        if (name.length()>200 || name.startsWith("/") || name.contains("\\") || name.contains(":") ||
            name.matches(".*[\\p{Cntrl}].*")) throw new IOException("Invalid filename");
        for (String part : name.split("/",-1))
            if (part.isEmpty() || part.equals(".") || part.equals("..")) throw new IOException("Invalid project path");
        long total=bytes.length;
        for (Map.Entry<String,byte[]> item:files.entrySet()) if (!item.getKey().equals(name)) total+=item.getValue().length;
        if (total>LIMIT || (!files.containsKey(name) && files.size()>=100)) throw new IOException("Limit is 100 files and 8 MB");
        files.put(name,bytes);
    }
    static Project unzip(InputStream in) throws IOException {
        Project result=new Project();
        int remaining=LIMIT;
        try (ZipInputStream zip=new ZipInputStream(in)) {
            ZipEntry entry;
            int count=0;
            while ((entry=zip.getNextEntry())!=null) {
                if (++count>200) throw new IOException("Too many archive entries");
                byte[] bytes=read(zip,remaining);
                remaining-=bytes.length;
                if (entry.isDirectory()) continue;
                if (result.files.containsKey(entry.getName())) throw new IOException("Duplicate path");
                result.put(entry.getName(),bytes);
            }
        }
        if (result.files.isEmpty()) throw new IOException("No readable ZIP entries");
        return result;
    }
    void write(OutputStream stream) throws IOException {
        try (ZipOutputStream zip = new ZipOutputStream(stream)) {
            for (Map.Entry<String,byte[]> file: files.entrySet()) {
                zip.putNextEntry(new ZipEntry(file.getKey()));
                zip.write(file.getValue());
                zip.closeEntry();
            }
        }
    }
    String context() throws JSONException {
        JSONArray list=new JSONArray();
        int remaining=48000;
        for (Map.Entry<String,byte[]> file:files.entrySet()) {
            String body=decode(file.getValue());
            JSONObject item=new JSONObject().put("name",file.getKey());
            if (body!=null && remaining>0) {
                int n=Math.min(remaining,body.length());
                item.put("text",body.substring(0,n)).put("truncated",n<body.length());
                remaining-=n;
            } else item.put("omitted",true);
            list.put(item);
        }
        return list.toString();
    }
}
