package fr.smaug.sudoku;

import android.graphics.Color;
import android.view.View;
import android.view.Window;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Accorde la barre d'état et la barre de navigation au thème choisi dans l'application. */
@CapacitorPlugin(name = "SystemBars")
public class SystemBarsPlugin extends Plugin {

    @PluginMethod
    public void set(PluginCall call) {
        String color = call.getString("color", "#EEF2F8");
        boolean light = Boolean.TRUE.equals(call.getBoolean("light", true));
        getActivity().runOnUiThread(() -> {
            try {
                int c = Color.parseColor(color);
                Window window = getActivity().getWindow();
                View decor = window.getDecorView();
                decor.setBackgroundColor(c);
                window.setStatusBarColor(c);
                window.setNavigationBarColor(c);
                WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(window, decor);
                bars.setAppearanceLightStatusBars(light);
                bars.setAppearanceLightNavigationBars(light);
                call.resolve();
            } catch (IllegalArgumentException e) {
                call.reject("Couleur invalide : " + color);
            }
        });
    }
}
