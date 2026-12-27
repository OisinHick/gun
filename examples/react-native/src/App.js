// Demo: sign up or sign in, and keep a list in your own user graph.
import { useEffect, useState } from 'react';
import { Button, ScrollView, StyleSheet, Text, TextInput } from 'react-native';
import gun from './gun';

const user = gun.user();

export default function App() {
	const [isSignedIn, setIsSignedIn] = useState(false);
	return (
		<ScrollView contentContainerStyle={styles.screen}>
			{isSignedIn ? <List /> : <SignIn onDone={() => setIsSignedIn(true)} />}
		</ScrollView>
	);
}

function SignIn({ onDone }) {
	const [alias, setAlias] = useState('');
	const [pass, setPass] = useState('');
	const [status, setStatus] = useState('');

	const signIn = () => {
		setStatus('Signing in...');
		user.auth(alias, pass, (ack) => (ack.err ? setStatus(ack.err) : onDone()));
	};
	const signUp = () => {
		setStatus('Signing up...');
		user.create(alias, pass, (ack) => (ack.err ? setStatus(ack.err) : signIn()));
	};

	return (
		<>
			<TextInput
				style={styles.input}
				placeholder="username"
				autoCapitalize="none"
				value={alias}
				onChangeText={setAlias}
			/>
			<TextInput
				style={styles.input}
				placeholder="passphrase, 8 characters or more"
				secureTextEntry
				value={pass}
				onChangeText={setPass}
			/>
			<Button title="Sign in" onPress={signIn} />
			<Button title="Sign up" onPress={signUp} />
			<Text>{status}</Text>
		</>
	);
}

function List() {
	const [items, setItems] = useState({});
	const [text, setText] = useState('');

	useEffect(() => {
		const list = user.get('list').map();
		list.on((item, key) => setItems((known) => ({ ...known, [key]: item && item.text })));
		return () => list.off();
	}, []);

	const add = () => {
		if (text) {
			user.get('list').set({ text });
			setText('');
		}
	};

	return (
		<>
			{Object.keys(items)
				.filter((key) => items[key])
				.map((key) => (
					<Text key={key}>* {items[key]}</Text>
				))}
			<TextInput style={styles.input} placeholder="text here" value={text} onChangeText={setText} />
			<Button title="Add to list" onPress={add} />
		</>
	);
}

const styles = StyleSheet.create({
	screen: { flexGrow: 1, justifyContent: 'center', padding: 32, gap: 12 },
	input: { borderWidth: 1, borderRadius: 5, padding: 12 }
});
