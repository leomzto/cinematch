package br.com.cinematch.app;

import android.content.Context;
import android.util.AttributeSet;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputConnection;
import android.view.inputmethod.InputMethodManager;
import com.getcapacitor.CapacitorWebView;

public class ClaquetWebView extends CapacitorWebView {

    private volatile boolean softInputSuppressed = false;

    public ClaquetWebView(Context context, AttributeSet attrs) {
        super(context, attrs);
    }

    public void setSoftInputSuppressed(boolean suppressed) {
        this.softInputSuppressed = suppressed;
        if (suppressed && getContext() != null) {
            InputMethodManager imm = (InputMethodManager) getContext().getSystemService(Context.INPUT_METHOD_SERVICE);
            if (imm != null && getWindowToken() != null) {
                imm.hideSoftInputFromWindow(getWindowToken(), 0);
            }
        }
    }

    @Override
    public boolean onCheckIsTextEditor() {
        if ("tv".equals(BuildConfig.FLAVOR) && softInputSuppressed) {
            return false;
        }
        return super.onCheckIsTextEditor();
    }

    @Override
    public InputConnection onCreateInputConnection(EditorInfo outAttrs) {
        if ("tv".equals(BuildConfig.FLAVOR) && softInputSuppressed) {
            return null;
        }
        InputConnection ic = super.onCreateInputConnection(outAttrs);
        if (outAttrs != null) {
            outAttrs.imeOptions |= EditorInfo.IME_FLAG_NO_EXTRACT_UI
                | EditorInfo.IME_FLAG_NO_FULLSCREEN
                | EditorInfo.IME_FLAG_NO_ACCESSORY_ACTION;
            if ("tv".equals(BuildConfig.FLAVOR) && outAttrs.privateImeOptions == null) {
                outAttrs.privateImeOptions = "nm";
            }
        }
        return ic;
    }

    @Override
    public boolean performLongClick() {
        if ("tv".equals(BuildConfig.FLAVOR)) {
            return true;
        }
        return super.performLongClick();
    }

    @Override
    public boolean performLongClick(float x, float y) {
        if ("tv".equals(BuildConfig.FLAVOR)) {
            return true;
        }
        return super.performLongClick(x, y);
    }
}
