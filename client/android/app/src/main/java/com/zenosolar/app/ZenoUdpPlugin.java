package com.zenosolar.app;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.LinkAddress;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;

/**
 * UDP cho cấu hình Wi-Fi datalogger qua SoftAP (giống UdpHelper của app Sun Wise):
 * nghe cổng 58898, gửi tới 10.10.100.254:58899. Socket được gắn vào mạng Wi-Fi
 * để Android không đẩy gói tin sang 4G khi Wi-Fi của datalogger không có Internet.
 */
@CapacitorPlugin(name = "ZenoUdp")
public class ZenoUdpPlugin extends Plugin {
    private DatagramSocket socket;
    private Thread reader;

    private Network findWifiNetwork() {
        ConnectivityManager cm = (ConnectivityManager) getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
        if (cm == null) return null;
        for (Network n : cm.getAllNetworks()) {
            NetworkCapabilities caps = cm.getNetworkCapabilities(n);
            if (caps != null && caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) return n;
        }
        return null;
    }

    @PluginMethod
    public void isFirebaseConfigured(PluginCall call) {
        JSObject ret = new JSObject();
        boolean ok = false;
        try {
            Context ctx = getContext();
            int resId = ctx.getResources().getIdentifier("google_app_id", "string", ctx.getPackageName());
            ok = (resId != 0 && !ctx.getString(resId).trim().isEmpty());
        } catch (Exception ignored) { }
        ret.put("configured", ok);
        call.resolve(ret);
    }

    @PluginMethod
    public void wifiInfo(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("onWifi", false);
        ret.put("ip", "");
        try {
            ConnectivityManager cm = (ConnectivityManager) getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
            Network wifi = findWifiNetwork();
            if (cm != null && wifi != null) {
                ret.put("onWifi", true);
                LinkProperties lp = cm.getLinkProperties(wifi);
                if (lp != null) {
                    for (LinkAddress la : lp.getLinkAddresses()) {
                        if (la.getAddress() instanceof Inet4Address) {
                            ret.put("ip", la.getAddress().getHostAddress());
                            break;
                        }
                    }
                }
            }
        } catch (Exception ignored) { }
        call.resolve(ret);
    }

    @PluginMethod
    public void start(PluginCall call) {
        int port = call.getInt("localPort", 58898);
        try {
            closeSocket();
            DatagramSocket s = new DatagramSocket(null);
            s.setReuseAddress(true);
            s.setBroadcast(true);
            s.bind(new InetSocketAddress(port));
            Network wifi = findWifiNetwork();
            if (wifi != null) {
                try { wifi.bindSocket(s); } catch (Exception ignored) { }
            }
            socket = s;
            reader = new Thread(() -> {
                byte[] buf = new byte[8192];
                while (socket != null && !socket.isClosed()) {
                    try {
                        DatagramPacket p = new DatagramPacket(buf, buf.length);
                        socket.receive(p);
                        JSObject ev = new JSObject();
                        ev.put("data", new String(p.getData(), 0, p.getLength(), StandardCharsets.ISO_8859_1));
                        ev.put("host", p.getAddress() != null ? p.getAddress().getHostAddress() : "");
                        ev.put("port", p.getPort());
                        notifyListeners("message", ev);
                    } catch (Exception e) {
                        if (socket == null || socket.isClosed()) break;
                    }
                }
            }, "ZenoUdpReader");
            reader.setDaemon(true);
            reader.start();
            call.resolve();
        } catch (Exception e) {
            call.reject("Không mở được cổng UDP " + port + ": " + e.getMessage());
        }
    }

    @PluginMethod
    public void send(PluginCall call) {
        final String host = call.getString("host", "10.10.100.254");
        final int port = call.getInt("port", 58899);
        final String data = call.getString("data", "");
        if (socket == null) {
            call.reject("UDP chưa mở (gọi start trước).");
            return;
        }
        new Thread(() -> {
            try {
                byte[] bytes = data.getBytes(StandardCharsets.ISO_8859_1);
                DatagramPacket p = new DatagramPacket(bytes, bytes.length, InetAddress.getByName(host), port);
                socket.send(p);
                JSObject ret = new JSObject();
                ret.put("sent", bytes.length);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Gửi UDP thất bại: " + e.getMessage());
            }
        }).start();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        closeSocket();
        call.resolve();
    }

    private void closeSocket() {
        try { if (socket != null) socket.close(); } catch (Exception ignored) { }
        socket = null;
        reader = null;
    }

    @Override
    protected void handleOnDestroy() {
        closeSocket();
    }
}
