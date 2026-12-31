import { expect, it, jest } from '@jest/globals';
import { HeaderHeightContext } from 'expo-router/react-navigation';
import { KeyboardAvoidingView, ScrollView, Text, TextInput } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { AuthForm } from '../AuthForm';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));

const offset = async (header?: number) => {
  const form = <AuthForm title="注册"><Text>表单</Text></AuthForm>;
  let tree!: ReactTestRenderer;
  await act(async () => { tree = create(header === undefined ? form : <HeaderHeightContext.Provider value={header}>{form}</HeaderHeightContext.Provider>); });
  const value = tree.root.findByType(KeyboardAvoidingView).props.keyboardVerticalOffset;
  await act(async () => tree.unmount());
  return value;
};

// Without the header height the form stops one header short and the last field stays behind the keyboard.
it('counts the navigation header when making room for the keyboard', async () => {
  expect(await offset(88)).toBe(88);
});

it('adds nothing on the login screen, which has no header', async () => {
  expect(await offset()).toBe(0);
});

it('scrolls the focused field clear when the keyboard grows, and stays put when it already fits', async () => {
  let tree!: ReactTestRenderer;
  await act(async () => { tree = create(<AuthForm title="注册"><Text>表单</Text></AuthForm>); });
  const list = tree.root.findByType(ScrollView);
  const scrollTo = jest.spyOn(list.instance as ScrollView, 'scrollTo').mockImplementation(() => {});
  const focused = jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue({
    measureLayout: (_content: unknown, done: (x: number, y: number, width: number, height: number) => void) => done(0, 500, 300, 44),
  } as unknown as ReturnType<typeof TextInput.State.currentlyFocusedInput>);
  const layout = (height: number) => act(async () => list.props.onLayout({ nativeEvent: { layout: { height } } }));

  await layout(700);
  expect(scrollTo).not.toHaveBeenCalled();
  await layout(400);
  expect(scrollTo).toHaveBeenCalledWith({ y: 170, animated: true });

  scrollTo.mockClear();
  await act(async () => list.props.onScroll({ nativeEvent: { contentOffset: { y: 200 } } }));
  await layout(400);
  expect(scrollTo).not.toHaveBeenCalled();
  focused.mockRestore();
  await act(async () => tree.unmount());
});
