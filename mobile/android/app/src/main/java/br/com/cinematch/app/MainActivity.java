package br.com.cinematch.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ClaquetDlnaPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
