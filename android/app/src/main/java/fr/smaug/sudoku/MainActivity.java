package fr.smaug.sudoku;

import android.os.Bundle;
import android.os.Environment;
import com.getcapacitor.BridgeActivity;
import java.io.File;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // A restored activity may be about to receive the picture just taken: leave it alone.
        if (savedInstanceState == null) deleteTakenPhotos();
    }

    // Each picture taken for a puzzle leaves a file in the app's private folder. The app only needs what it
    // read from it, and the privacy policy says that photos are not kept.
    private void deleteTakenPhotos() {
        File folder = getExternalFilesDir(Environment.DIRECTORY_PICTURES);
        File[] photos = folder == null ? null : folder.listFiles((dir, name) -> name.startsWith("JPEG_") && name.endsWith(".jpg"));
        if (photos == null) return;
        for (File photo : photos) photo.delete();
    }
}
