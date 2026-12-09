package feature_test

import (
	"encoding/binary"
	"fmt"
	"strings"
	"testing"

	"go.laravel.com/httpclienttest"
	"go.laravel.com/laraveltest"
	"go.laravel.com/webtest"

	"app/database/factories"
	"app/tests"
)

func sttEnv(vars map[string]string) laraveltest.Option {
	base := map[string]string{
		"STT_PROVIDER": "groq", "STT_FALLBACK": "", "STT_MODEL": "", "STT_LANGUAGE": "",
		"GROQ_API_KEY": "", "OPENAI_API_KEY": "",
	}
	for k, v := range vars {
		base[k] = v
	}

	return laraveltest.Env(base)
}

// tinyWAV is a valid, silent 0.1s WAV file, enough for the server's audio type check...
func tinyWAV() []byte {
	const rate, samples = 8000, 800
	data := make([]byte, samples*2)
	h := make([]byte, 44)
	copy(h[0:], "RIFF")
	binary.LittleEndian.PutUint32(h[4:], uint32(36+len(data)))
	copy(h[8:], "WAVEfmt ")
	binary.LittleEndian.PutUint32(h[16:], 16)
	binary.LittleEndian.PutUint16(h[20:], 1)
	binary.LittleEndian.PutUint16(h[22:], 1)
	binary.LittleEndian.PutUint32(h[24:], rate)
	binary.LittleEndian.PutUint32(h[28:], rate*2)
	binary.LittleEndian.PutUint16(h[32:], 2)
	binary.LittleEndian.PutUint16(h[34:], 16)
	copy(h[36:], "data")
	binary.LittleEndian.PutUint32(h[40:], uint32(len(data)))

	return append(h, data...)
}

func voiceNote() webtest.File {
	return webtest.File{Field: "audio", Name: "note.wav", Content: tinyWAV()}
}

func TestVoiceNotesAreTranscribedWithGroq(t *testing.T) {
	client := tests.New(t, sttEnv(map[string]string{"GROQ_API_KEY": "gsk-test"}))
	groq := httpclienttest.New(client).Respond("api.groq.com/openai/v1/audio/transcriptions",
		httpclienttest.JSON(map[string]string{"text": " Gave Rahul 1500 for petrol "}))
	user := client.Create(factories.User)

	client.ActingAs(&user).Upload("/api/v1/transcriptions", nil, voiceNote()).
		AssertOK().
		AssertJSONPath("data.text", "Gave Rahul 1500 for petrol").
		AssertJSONPath("data.provider", "groq")

	groq.AssertSentCount(1)
	groq.AssertSent(func(req *httpclienttest.Request) bool {
		return req.HasHeader("Authorization", "Bearer gsk-test") &&
			req.HasFile("file", "note.wav") &&
			strings.Contains(fmt.Sprint(req.Data()["model"]), "whisper-large-v3-turbo")
	})
}

func TestVoiceNotesFallBackToTheNextProvider(t *testing.T) {
	client := tests.New(t, sttEnv(map[string]string{
		"GROQ_API_KEY": "gsk-test", "OPENAI_API_KEY": "sk-test", "STT_FALLBACK": "openai",
	}))
	httpclienttest.New(client).
		Respond("api.groq.com/*", httpclienttest.Status(503)).
		Respond("api.openai.com/v1/audio/transcriptions", httpclienttest.JSON(map[string]string{"text": "Amit se 2000 liye"}))
	user := client.Create(factories.User)

	client.ActingAs(&user).Upload("/api/v1/transcriptions", nil, voiceNote()).
		AssertOK().
		AssertJSONPath("data.provider", "openai").
		AssertJSONPath("data.text", "Amit se 2000 liye")
}

func TestVoiceInputWithoutAProviderSaysSo(t *testing.T) {
	client := tests.New(t, sttEnv(nil))
	user := client.Create(factories.User)

	client.ActingAs(&user).Upload("/api/v1/transcriptions", nil, voiceNote()).AssertStatus(503)
}

func TestOnlyAudioCanBeTranscribed(t *testing.T) {
	client := tests.New(t, sttEnv(map[string]string{"GROQ_API_KEY": "gsk-test"}))
	stt := httpclienttest.New(client)
	user := client.Create(factories.User)

	client.ActingAs(&user).Upload("/api/v1/transcriptions", nil,
		webtest.File{Field: "audio", Name: "note.wav", Content: []byte("definitely not audio, just text")}).
		AssertStatus(422)
	client.ActingAs(&user).Upload("/api/v1/transcriptions", nil).AssertStatus(422)

	stt.AssertNothingSent()
}
